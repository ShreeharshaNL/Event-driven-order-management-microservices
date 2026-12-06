import { canTransitionOrderStatus } from './security.js';

export function createEnvelope({
    eventType,
    aggregateId,
    correlationId,
    idempotencyKey,
    sourceService,
    failureMode = 'NONE',
    attempt = 1,
    payload = {},
}) {
    return {
        schemaVersion: '2.0',
        eventId: `evt-${crypto.randomUUID()}`,
        eventType,
        aggregateId,
        correlationId: correlationId || `corr-${crypto.randomUUID()}`,
        idempotencyKey,
        sourceService,
        failureMode: String(failureMode || 'NONE').toUpperCase(),
        attempt,
        occurredAt: new Date().toISOString(),
        payload,
    };
}

async function appendStreamEvent(db, { topic, eventType, aggregateId, idempotencyKey, payload, latencyMs = 2, status = 'COMMITTED' }) {
    const offsetRes = await db.prepare('SELECT COALESCE(MAX(offset_val), 1000) + 1 AS next_off FROM kafka_event_stream').first();
    const nextOff = Number(offsetRes?.next_off || 1001);
    const id = `evt-${crypto.randomUUID().slice(0, 12)}`;
    // Ensure unique idempotency_key column constraint in legacy kafka_event_stream table by prefixing event id
    const streamKey = `${idempotencyKey}:${topic}:${id}`;
    await db.prepare(
        `INSERT INTO kafka_event_stream (id, event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, ack_latency_ms, status)
         SELECT ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?`
    ).bind(
        id, id, topic, nextOff, eventType, aggregateId, streamKey,
        JSON.stringify(payload), latencyMs, status
    ).run().catch(async () => {
        // Legacy D1 schema does not have an `id` column; use exact columns from remote schema
        await db.prepare(
            `INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status)
             VALUES (?, ?, 0, ?, ?, ?, ?, ?, 'cloudflare-queues-worker', ?, ?)`
        ).bind(
            id, topic, nextOff, eventType, aggregateId, streamKey,
            JSON.stringify(payload), latencyMs, status
        ).run();
    });
}

async function appendTrace(db, { orderId, correlationId, step, serviceName, status, durationMs, attempt = 1, compensation = 0, detail }) {
    await db.prepare(
        `INSERT INTO saga_traces (id, order_id, correlation_id, step, service_name, status, duration_ms, attempt, compensation, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
        `tr-${crypto.randomUUID().slice(0, 12)}`,
        orderId, correlationId, step, serviceName, status,
        Math.max(1, Math.round(durationMs)), attempt, compensation ? 1 : 0, detail
    ).run();
}

async function transitionOrder(db, orderId, targetStatus, extraSql = '', extraBinds = []) {
    const row = await db.prepare('SELECT status FROM orders WHERE id = ?').bind(orderId).first();
    if (!row || !canTransitionOrderStatus(row.status, targetStatus)) {
        return false;
    }
    const sql = `UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP${extraSql ? ', ' + extraSql : ''} WHERE id = ?`;
    await db.prepare(sql).bind(targetStatus, ...extraBinds, orderId).run();
    return true;
}

export async function handleOrdersCreatedStage(env, envelope, msgAttempt = 1) {
    const db = env.DB;
    const t0 = Date.now();
    const orderId = envelope.aggregateId;
    const mode = String(envelope.failureMode || 'NONE').toUpperCase();

    if (mode === 'POISON_DLQ') {
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'INVENTORY_POISON_FAULT',
            serviceName: 'queue-inventory-consumer', status: 'RETRYING',
            durationMs: Date.now() - t0, attempt: msgAttempt,
            detail: `Simulated consumer crash on attempt ${msgAttempt}; throwing for backoff + DLQ`,
        });
        throw new Error(`Simulated poison consumer crash (attempt ${msgAttempt}) for order ${orderId}`);
    }

    const dedupKey = `INV_RESERVE:${envelope.eventId}`;
    const already = await db.prepare('SELECT dedup_key FROM processed_events WHERE dedup_key = ?').bind(dedupKey).first();
    if (already) {
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'INVENTORY_DEDUPLICATED',
            serviceName: 'queue-inventory-consumer', status: 'DEDUP_SKIPPED',
            durationMs: Date.now() - t0, attempt: msgAttempt,
            detail: `Duplicate event ${envelope.eventId} skipped cleanly via processed_events`,
        });
        return;
    }

    const { itemId, quantity, itemName } = envelope.payload || {};
    if (mode === 'INVENTORY_FAIL') {
        await db.prepare("INSERT OR IGNORE INTO processed_events (dedup_key, event_type, aggregate_id) VALUES (?, 'InventoryFailed', ?)").bind(dedupKey, orderId).run();
        await transitionOrder(db, orderId, 'INVENTORY_FAILED', 'failure_reason = ?', ['Simulated inventory reservation failure']);
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'INVENTORY_FAILED',
            serviceName: 'queue-inventory-consumer', status: 'FAILED',
            durationMs: Date.now() - t0, attempt: msgAttempt,
            detail: 'Injected inventory failure; stock untouched and saga terminated cleanly',
        });
        await appendStreamEvent(db, {
            topic: 'nexus-inventory-events', eventType: 'InventoryFailed', aggregateId: orderId,
            idempotencyKey: envelope.idempotencyKey, payload: { orderId, reason: 'Simulated inventory failure' },
            latencyMs: Date.now() - t0, status: 'FAILED',
        });
        return;
    }

    const upd = await db.prepare(
        'UPDATE inventory SET stock = stock - ?, reserved_stock = reserved_stock + ?, updated_at = CURRENT_TIMESTAMP WHERE item_id = ? AND stock >= ?'
    ).bind(quantity, quantity, itemId, quantity).run();

    await db.prepare("INSERT OR IGNORE INTO processed_events (dedup_key, event_type, aggregate_id) VALUES (?, 'OrderCreated', ?)").bind(dedupKey, orderId).run();

    if (!upd?.meta?.changes) {
        await transitionOrder(db, orderId, 'INVENTORY_FAILED', 'failure_reason = ?', [`Insufficient available stock for ${itemName || itemId}`]);
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'INVENTORY_INSUFFICIENT_STOCK',
            serviceName: 'queue-inventory-consumer', status: 'FAILED',
            durationMs: Date.now() - t0, attempt: msgAttempt,
            detail: `Atomic conditional stock check failed for ${itemId} (qty=${quantity})`,
        });
        await appendStreamEvent(db, {
            topic: 'nexus-inventory-events', eventType: 'InventoryFailed', aggregateId: orderId,
            idempotencyKey: envelope.idempotencyKey, payload: { orderId, itemId, reason: 'INSUFFICIENT_STOCK' },
            latencyMs: Date.now() - t0, status: 'FAILED',
        });
        return;
    }

    await transitionOrder(db, orderId, 'INVENTORY_RESERVED');
    const ms = Date.now() - t0;
    await appendTrace(db, {
        orderId, correlationId: envelope.correlationId, step: 'INVENTORY_RESERVED',
        serviceName: 'queue-inventory-consumer', status: 'RESERVED', durationMs: ms, attempt: msgAttempt,
        detail: `Atomically reserved ${quantity}x ${itemId} (available stock decremented cleanly)`,
    });
    await appendStreamEvent(db, {
        topic: 'nexus-inventory-events', eventType: 'InventoryReserved', aggregateId: orderId,
        idempotencyKey: envelope.idempotencyKey, payload: { orderId, itemId, quantity, status: 'RESERVED' },
        latencyMs: ms,
    });

    const nextEnv = createEnvelope({
        eventType: 'InventoryReserved',
        aggregateId: orderId,
        correlationId: envelope.correlationId,
        idempotencyKey: envelope.idempotencyKey,
        sourceService: 'queue-inventory-consumer',
        failureMode: mode,
        payload: envelope.payload,
    });
    await env.INVENTORY_QUEUE.send(nextEnv);
}

export async function handleInventoryEventsStage(env, envelope, msgAttempt = 1) {
    const db = env.DB;
    const t0 = Date.now();
    const orderId = envelope.aggregateId;
    const dedupKey = `PAY:${envelope.eventId}`;

    const already = await db.prepare('SELECT dedup_key FROM processed_events WHERE dedup_key = ?').bind(dedupKey).first();
    const existingPay = await db.prepare('SELECT id FROM payments WHERE order_id = ?').bind(orderId).first();
    if (already || existingPay) return;

    await db.prepare("INSERT OR IGNORE INTO processed_events (dedup_key, event_type, aggregate_id) VALUES (?, 'InventoryReserved', ?)").bind(dedupKey, orderId).run();

    const mode = String(envelope.failureMode || 'NONE').toUpperCase();
    const totalAmount = Number(envelope.payload?.totalAmount || 0);
    const shouldDecline = mode === 'PAYMENT_FAIL' || mode === 'GATEWAY_UNAVAILABLE';
    const txnId = `${shouldDecline ? 'MOCK-DECLINE-' : 'MOCK-TXN-'}${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const reason = shouldDecline ? 'Simulated decline from MOCK_PAYMENT_GATEWAY (no real charge)' : null;

    await db.prepare(
        `INSERT INTO payments (id, order_id, amount, currency, payment_gateway, status, transaction_id, idempotency_hash, correlation_id, failure_reason)
         VALUES (?, ?, ?, 'USD', 'MOCK_PAYMENT_GATEWAY', ?, ?, ?, ?, ?)`
    ).bind(
        `pay-${crypto.randomUUID().slice(0, 12)}`, orderId, totalAmount,
        shouldDecline ? 'FAILED' : 'COMPLETED', txnId, `${envelope.idempotencyKey}:pay`,
        envelope.correlationId, reason
    ).run();

    const ms = Date.now() - t0;
    if (shouldDecline) {
        await transitionOrder(db, orderId, 'PAYMENT_FAILED', "compensation_status = 'COMPENSATING', failure_reason = ?", [reason]);
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'MOCK_PAYMENT_FAILED',
            serviceName: 'queue-payment-consumer', status: 'FAILED', durationMs: ms, attempt: msgAttempt,
            detail: `${txnId} declined; emitting PaymentFailed to trigger inventory compensation`,
        });
        await appendStreamEvent(db, {
            topic: 'nexus-payment-events', eventType: 'PaymentFailed', aggregateId: orderId,
            idempotencyKey: envelope.idempotencyKey, payload: { orderId, gateway: 'MOCK_PAYMENT_GATEWAY', reason },
            latencyMs: ms, status: 'FAILED',
        });
        await env.PAYMENT_QUEUE.send(createEnvelope({
            eventType: 'PaymentFailed', aggregateId: orderId, correlationId: envelope.correlationId,
            idempotencyKey: envelope.idempotencyKey, sourceService: 'queue-payment-consumer',
            payload: { ...envelope.payload, transactionId: txnId, reason },
        }));
    } else {
        await transitionOrder(db, orderId, 'PAYMENT_COMPLETED');
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'MOCK_PAYMENT_COMPLETED',
            serviceName: 'queue-payment-consumer', status: 'COMPLETED', durationMs: ms, attempt: msgAttempt,
            detail: `${txnId} approved cleanly via MOCK_PAYMENT_GATEWAY (no real money moved)`,
        });
        await appendStreamEvent(db, {
            topic: 'nexus-payment-events', eventType: 'PaymentCompleted', aggregateId: orderId,
            idempotencyKey: envelope.idempotencyKey, payload: { orderId, gateway: 'MOCK_PAYMENT_GATEWAY', transactionId: txnId },
            latencyMs: ms,
        });
        await env.PAYMENT_QUEUE.send(createEnvelope({
            eventType: 'PaymentCompleted', aggregateId: orderId, correlationId: envelope.correlationId,
            idempotencyKey: envelope.idempotencyKey, sourceService: 'queue-payment-consumer',
            payload: { ...envelope.payload, transactionId: txnId },
        }));
    }
}

export async function handlePaymentEventsStage(env, envelope, msgAttempt = 1) {
    const db = env.DB;
    const t0 = Date.now();
    const orderId = envelope.aggregateId;
    const dedupKey = `FINAL:${envelope.eventId}`;
    const already = await db.prepare('SELECT dedup_key FROM processed_events WHERE dedup_key = ?').bind(dedupKey).first();
    if (already) return;
    await db.prepare("INSERT OR IGNORE INTO processed_events (dedup_key, event_type, aggregate_id) VALUES (?, ?, ?)").bind(dedupKey, envelope.eventType, orderId).run();

    const { itemId, quantity, userEmail = 'demo@shreeharsha.online' } = envelope.payload || {};

    if (envelope.eventType === 'PaymentFailed') {
        await db.prepare(
            'UPDATE inventory SET stock = stock + ?, reserved_stock = MAX(0, reserved_stock - ?), updated_at = CURRENT_TIMESTAMP WHERE item_id = ?'
        ).bind(quantity, quantity, itemId).run();

        await transitionOrder(db, orderId, 'CANCELLED', "compensation_status = 'COMPENSATED'");
        await db.prepare(
            `INSERT INTO notifications (id, order_id, recipient_email, channel, event_trigger, subject, message_body, delivery_status, latency_ms)
             VALUES (?, ?, ?, 'MOCK_WEBHOOK_DISPATCH', 'PAYMENT_FAILED_COMPENSATED', ?, ?, 'SIMULATED_RECORDED', ?)`
        ).bind(
            `ntf-${crypto.randomUUID().slice(0, 12)}`, orderId, userEmail,
            `Order ${orderId} Cancelled & Stock Compensated`,
            `Simulated notification recorded: mock payment failed; released ${quantity}x ${itemId} back to available inventory.`,
            Math.max(1, Date.now() - t0)
        ).run();

        const ms = Date.now() - t0;
        await appendTrace(db, {
            orderId, correlationId: envelope.correlationId, step: 'INVENTORY_COMPENSATED',
            serviceName: 'queue-compensation-consumer', status: 'COMPENSATED',
            durationMs: ms, attempt: msgAttempt, compensation: 1,
            detail: `Compensating rollback released ${quantity}x ${itemId} back to available inventory -> Order CANCELLED`,
        });
        await appendStreamEvent(db, {
            topic: 'nexus-payment-events', eventType: 'InventoryCompensated', aggregateId: orderId,
            idempotencyKey: envelope.idempotencyKey, payload: { orderId, itemId, restoredQuantity: quantity },
            latencyMs: ms,
        });
        return;
    }

    await transitionOrder(db, orderId, 'COMPLETED');
    await db.prepare(
        `INSERT INTO notifications (id, order_id, recipient_email, channel, event_trigger, subject, message_body, delivery_status, latency_ms)
         VALUES (?, ?, ?, 'MOCK_WEBHOOK_DISPATCH', 'ORDER_COMPLETED', ?, ?, 'SIMULATED_RECORDED', ?)`
    ).bind(
        `ntf-${crypto.randomUUID().slice(0, 12)}`, orderId, userEmail,
        `Order ${orderId} Dispatched (Simulated)`,
        `Simulated webhook dispatch recorded for order ${orderId}; mock payment settled and inventory committed.`,
        Math.max(1, Date.now() - t0)
    ).run();

    const ms = Date.now() - t0;
    await appendTrace(db, {
        orderId, correlationId: envelope.correlationId, step: 'ORDER_COMPLETED',
        serviceName: 'queue-finalizer-consumer', status: 'COMPLETED', durationMs: ms, attempt: msgAttempt,
        detail: 'Simulated notification recorded; state machine finalized order at COMPLETED',
    });
    await appendStreamEvent(db, {
        topic: 'nexus-payment-events', eventType: 'OrderCompleted', aggregateId: orderId,
        idempotencyKey: envelope.idempotencyKey, payload: { orderId, status: 'COMPLETED' },
        latencyMs: ms,
    });
}
