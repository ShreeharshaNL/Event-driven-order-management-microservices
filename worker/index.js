import { authenticateRequest, checkRateLimit, hashPassword, sha256Hex, signJwt, verifyPassword } from './security.js';
import {
    createEnvelope,
    handleInventoryEventsStage,
    handleOrdersCreatedStage,
    handlePaymentEventsStage,
} from './saga.js';

function jsonResp(data, status = 200, extra = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-Correlation-Id',
            'Content-Type': 'application/json',
            ...extra,
        },
    });
}

function percentiles(nums) {
    if (!nums.length) return { p50: 0, p95: 0, avg: 0 };
    const sorted = [...nums].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)];
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    const avg = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);
    return { p50, p95, avg };
}

export default {
    async queue(batch, env) {
        const db = env.DB;
        const qName = batch.queue;

        if (qName === 'nexus-saga-dlq') {
            for (const msg of batch.messages) {
                const envBody = msg.body || {};
                await db.prepare(
                    `INSERT INTO dlq_events (id, source_queue, aggregate_id, event_id, payload_json, status, error_message)
                     VALUES (?, ?, ?, ?, ?, 'DEAD_LETTERED', ?)`
                ).bind(
                    `dlq-${crypto.randomUUID().slice(0, 10)}`,
                    envBody.sourceService || 'nexus-queue',
                    envBody.aggregateId || 'unknown',
                    envBody.eventId || msg.id,
                    JSON.stringify(envBody),
                    `Dead-lettered after exhausting retries in queue stage`
                ).run();
                msg.ack();
            }
            return;
        }

        for (const msg of batch.messages) {
            const envelope = msg.body;
            const attempts = msg.attempts || 1;
            try {
                if (qName === 'nexus-orders-created') {
                    await handleOrdersCreatedStage(env, envelope, attempts);
                } else if (qName === 'nexus-inventory-events') {
                    await handleInventoryEventsStage(env, envelope, attempts);
                } else if (qName === 'nexus-payment-events') {
                    await handlePaymentEventsStage(env, envelope, attempts);
                }
                msg.ack();
            } catch (err) {
                // Exponential backoff retry until max_retries -> automatic routing to nexus-saga-dlq
                const delaySeconds = Math.min(30, 2 ** attempts);
                msg.retry({ delaySeconds });
            }
        }
    },

    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname;
        const method = request.method;

        if (method === 'OPTIONS') {
            return new Response(null, {
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
                    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-Correlation-Id',
                },
            });
        }

        if (!path.startsWith('/api/')) {
            return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not Found', { status: 404 });
        }

        const apiPath = path.replace(/^\/api/, '');
        const db = env.DB;
        if (!db) return jsonResp({ error: "D1 database 'DB' not bound" }, 500);

        const correlationId = request.headers.get('X-Correlation-Id') || `corr-${crypto.randomUUID().slice(0, 12)}`;
        const baseHeaders = { 'X-Correlation-Id': correlationId };

        try {
            let authUser = null;
            try { authUser = await authenticateRequest(request, env); } catch { authUser = null; }
            const userId = authUser?.sub || null;

            const clientKey = userId || `ip:${request.headers.get('CF-Connecting-IP') || 'anon'}`;
            const rl = await checkRateLimit(db, clientKey, 60);
            if (!rl.allowed) {
                return jsonResp({ error: 'Rate limit exceeded (60 req/min)' }, 429, { ...baseHeaders, 'Retry-After': String(rl.retryAfter || 60) });
            }

            // -------- HEALTH --------
            if (apiPath === '/health' && method === 'GET') {
                await db.prepare('SELECT 1').first();
                const orderCount = await db.prepare('SELECT COUNT(*) AS cnt FROM orders').first();
                return jsonResp({
                    status: 'HEALTHY',
                    service: 'Nexus Event-Driven Order Management Edge Gateway',
                    architecture: 'CLOUDFLARE_QUEUES_AND_D1',
                    note: 'Edge uses Cloudflare Queues + D1; local repo uses Spring Boot + Apache Kafka + PostgreSQL.',
                    queues: {
                        ordersCreated: Boolean(env.ORDERS_QUEUE),
                        inventoryEvents: Boolean(env.INVENTORY_QUEUE),
                        paymentEvents: Boolean(env.PAYMENT_QUEUE),
                        sagaDlq: Boolean(env.SAGA_DLQ),
                    },
                    totalOrders: Number(orderCount?.cnt || 0),
                    timestamp: new Date().toISOString(),
                }, 200, baseHeaders);
            }

            // -------- AUTHENTICATION --------
            if (apiPath === '/auth/register' && method === 'POST') {
                const body = await request.json().catch(() => null);
                if (!body || !body.email || !body.password || body.password.length < 8) {
                    return jsonResp({ error: 'Valid email and password (min 8 chars) required' }, 400, baseHeaders);
                }
                const email = String(body.email).trim().toLowerCase();
                const name = String(body.name || email.split('@')[0]).trim();
                const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
                if (existing) return jsonResp({ error: 'Account already registered' }, 409, baseHeaders);
                const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
                const pwHash = await hashPassword(body.password);
                await db.prepare("INSERT INTO users (id, name, email, organization, role, password_hash) VALUES (?, ?, ?, 'External Workspace', 'ROLE_USER', ?)")
                    .bind(id, name, email, pwHash).run();
                const token = await signJwt({ sub: id, email, name, role: 'ROLE_USER' }, env);
                return jsonResp({ access_token: token, token_type: 'bearer', user: { id, name, email, role: 'ROLE_USER' } }, 201, baseHeaders);
            }

            if (apiPath === '/auth/login' && method === 'POST') {
                const body = await request.json().catch(() => null);
                if (!body || !body.email || !body.password) return jsonResp({ error: 'Email and password required' }, 400, baseHeaders);
                const user = await db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?')
                    .bind(String(body.email).trim().toLowerCase()).first();
                if (!user || !(await verifyPassword(body.password, user.password_hash))) {
                    return jsonResp({ error: 'Invalid credentials' }, 401, baseHeaders);
                }
                const token = await signJwt({ sub: user.id, email: user.email, name: user.name, role: user.role }, env);
                return jsonResp({ access_token: token, token_type: 'bearer', user: { id: user.id, name: user.name, email: user.email, role: user.role } }, 200, baseHeaders);
            }

            if (apiPath === '/auth/demo' && method === 'POST') {
                const demo = { id: 'usr-demo', email: 'demo@shreeharsha.online', name: 'Portfolio Demo Reviewer', role: 'ROLE_DEMO' };
                const token = await signJwt({ sub: demo.id, email: demo.email, name: demo.name, role: demo.role }, env);
                return jsonResp({ access_token: token, token_type: 'bearer', user: demo }, 200, baseHeaders);
            }

            if (apiPath === '/auth/me' && method === 'GET') {
                if (!userId) return jsonResp({ error: 'Authentication required' }, 401, baseHeaders);
                return jsonResp({ user: { id: userId, email: authUser.email, name: authUser.name, role: authUser.role } }, 200, baseHeaders);
            }

            // -------- CATALOG INVENTORY --------
            if (apiPath === '/inventory' && method === 'GET') {
                const { results } = await db.prepare('SELECT * FROM inventory ORDER BY price DESC').all();
                return jsonResp({ success: true, items: results || [] }, 200, baseHeaders);
            }

            // -------- ORDERS TIMELINE (STRICTLY POSTMAN + AUTH COMPATIBLE) --------
            const detail = apiPath.match(/^\/orders\/([^/]+)\/timeline$/);
            if (detail && method === 'GET') {
                const rawOffset = url.searchParams.get('offset') ?? '0';
                const offset = Number(rawOffset);
                if (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset)) {
                    return jsonResp({ error: 'Invalid offset' }, 400, baseHeaders);
                }
                const id = decodeURIComponent(detail[1]);
                const order = await db.prepare('SELECT id, user_id, visibility FROM orders WHERE id = ?').bind(id).first();
                if (!order || (order.visibility !== 'public_demo' && order.user_id !== userId)) {
                    return jsonResp({ error: 'Record not found' }, 404, baseHeaders);
                }
                const page = await db.prepare(
                    'SELECT event_type, topic, status, ack_latency_ms, created_at FROM kafka_event_stream WHERE aggregate_id = ? ORDER BY offset_val ASC LIMIT 9 OFFSET ?'
                ).bind(id, offset).all();
                const tracesRes = await db.prepare(
                    'SELECT * FROM saga_traces WHERE order_id = ? ORDER BY created_at ASC LIMIT 25'
                ).bind(id).all();
                return jsonResp({
                    entries: (page.results || []).slice(0, 8),
                    nextOffset: (page.results || []).length > 8 ? offset + 8 : null,
                    sagaTraces: tracesRes.results || [],
                }, 200, baseHeaders);
            }

            const singleOrder = apiPath.match(/^\/orders\/([^/]+)$/);
            if (singleOrder && method === 'GET') {
                const id = decodeURIComponent(singleOrder[1]);
                const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
                if (!order || (order.visibility !== 'public_demo' && order.user_id !== userId)) {
                    return jsonResp({ error: 'Order not found' }, 404, baseHeaders);
                }
                const traces = await db.prepare('SELECT * FROM saga_traces WHERE order_id = ? ORDER BY created_at ASC').bind(id).all();
                const payment = await db.prepare('SELECT status, payment_gateway, transaction_id, failure_reason FROM payments WHERE order_id = ?').bind(id).first();
                return jsonResp({ success: true, order, traces: traces.results || [], payment: payment || null }, 200, baseHeaders);
            }

            if (apiPath === '/orders' && method === 'GET') {
                const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') ?? 20)));
                const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
                const where = userId ? "(o.visibility = 'public_demo' OR o.user_id = ?)" : "o.visibility = 'public_demo'";
                const binds = userId ? [userId] : [];
                const { results } = await db.prepare(
                    `SELECT o.*, p.payment_gateway, p.status AS payment_status, p.transaction_id
                     FROM orders o LEFT JOIN payments p ON p.order_id = o.id
                     WHERE ${where} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
                ).bind(...binds, limit + 1, offset).all();
                const rows = results || [];
                return jsonResp({
                    success: true,
                    orders: rows.slice(0, limit),
                    nextOffset: rows.length > limit ? offset + limit : null,
                }, 200, baseHeaders);
            }

            // -------- CREATE ORDER (JWT + IDEMPOTENCY + TRANSACTIONAL OUTBOX + QUEUES) --------
            if (apiPath === '/orders' && method === 'POST') {
                if (!userId) return jsonResp({ error: 'Authentication required. Sign in or click Demo Session.' }, 401, baseHeaders);
                const body = await request.json().catch(() => null);
                if (!body || typeof body !== 'object') return jsonResp({ error: 'Invalid JSON payload' }, 400, baseHeaders);

                const itemId = String(body.itemId || '').trim();
                const quantity = Number(body.quantity);
                const destination = String(body.destination || '').trim();
                const failureMode = String(body.failureMode || (body.simulateFail ? 'INVENTORY_FAIL' : 'NONE')).toUpperCase();
                if (!itemId || !Number.isInteger(quantity) || quantity < 1 || quantity > 50 || destination.length < 2) {
                    return jsonResp({ error: 'Provide valid itemId, integer quantity (1..50), and destination.' }, 400, baseHeaders);
                }

                const idemKey = request.headers.get('Idempotency-Key') || String(body.idempotencyKey || `idem-${crypto.randomUUID()}`);
                const reqHash = await sha256Hex(JSON.stringify({ userId, itemId, quantity, destination, failureMode }));
                const existingIdem = await db.prepare('SELECT request_hash, order_id FROM idempotency_keys WHERE user_id = ? AND idempotency_key = ?')
                    .bind(userId, idemKey).first();

                if (existingIdem) {
                    if (existingIdem.request_hash !== reqHash) {
                        return jsonResp({ error: 'Idempotency-Key reused with different payload' }, 409, baseHeaders);
                    }
                    const existingOrder = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(existingIdem.order_id).first();
                    return jsonResp({ success: true, idempotentReplay: true, orderId: existingOrder.id, orderNumber: existingOrder.order_number, order: existingOrder }, 200, baseHeaders);
                }

                // Look up canonical server-side price (never trust client price)
                const item = await db.prepare('SELECT * FROM inventory WHERE item_id = ?').bind(itemId).first();
                if (!item) return jsonResp({ error: 'Catalog item not found' }, 404, baseHeaders);

                const totalAmount = Number((Number(item.price) * quantity).toFixed(2));
                const orderId = `ord-${crypto.randomUUID().slice(0, 12)}`;
                const orderNumber = `NX-${Math.floor(10000 + Math.random() * 90000)}`;
                const visibility = authUser.role === 'ROLE_DEMO' ? 'public_demo' : 'private';

                const envelope = createEnvelope({
                    eventType: 'OrderCreated',
                    aggregateId: orderId,
                    correlationId,
                    idempotencyKey: idemKey,
                    sourceService: 'api-gateway-edge',
                    failureMode,
                    payload: {
                        orderId,
                        orderNumber,
                        userId,
                        userEmail: authUser.email,
                        itemId,
                        itemName: item.name,
                        quantity,
                        unitPrice: item.price,
                        totalAmount,
                        destination,
                    },
                });

                const outboxId = `obx-${crypto.randomUUID().slice(0, 12)}`;
                const offsetRow = await db.prepare('SELECT COALESCE(MAX(offset_val), 1000) + 1 AS next_off FROM kafka_event_stream').first();
                const nextOff = Number(offsetRow?.next_off || 1001);

                // Atomic Outbox + Order + Idempotency Key commit
                await db.batch([
                    db.prepare('INSERT OR IGNORE INTO users (id, name, email, organization, role) VALUES (?, ?, ?, ?, ?)')
                        .bind(userId, authUser.name || 'User', authUser.email || `${userId}@example.com`, 'Nexus', authUser.role || 'ROLE_USER'),
                    db.prepare(
                        `INSERT INTO orders (id, order_number, user_id, total_amount, status, shipping_destination, correlation_id, idempotency_key, visibility, failure_mode)
                         VALUES (?, ?, ?, ?, 'CREATED', ?, ?, ?, ?, ?)`
                    ).bind(orderId, orderNumber, userId, totalAmount, destination, correlationId, idemKey, visibility, failureMode),
                    db.prepare('INSERT INTO order_items (id, order_id, item_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)')
                        .bind(`oi-${crypto.randomUUID().slice(0, 10)}`, orderId, itemId, quantity, item.price),
                    db.prepare('INSERT INTO idempotency_keys (id, user_id, idempotency_key, request_hash, order_id) VALUES (?, ?, ?, ?, ?)')
                        .bind(`idk-${crypto.randomUUID().slice(0, 10)}`, userId, idemKey, reqHash, orderId),
                    db.prepare(
                        `INSERT INTO outbox_events (id, aggregate_id, queue_name, event_type, correlation_id, idempotency_key, payload_json, status)
                         VALUES (?, ?, 'nexus-orders-created', 'OrderCreated', ?, ?, ?, 'PENDING')`
                    ).bind(outboxId, orderId, correlationId, idemKey, JSON.stringify(envelope)),
                    db.prepare(
                        `INSERT INTO saga_traces (id, order_id, correlation_id, step, service_name, status, duration_ms, detail)
                         VALUES (?, ?, ?, 'ORDER_CREATED_OUTBOX', 'edge-order-service', 'COMMITTED', 2, ?)`
                    ).bind(`tr-${crypto.randomUUID().slice(0, 12)}`, orderId, correlationId, `Order + Outbox + Idempotency committed atomically (mode=${failureMode})`),
                    db.prepare(
                        `INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status)
                         VALUES (?, 'nexus-orders-created', 0, ?, 'OrderCreated', ?, ?, ?, 'cloudflare-queues-worker', 2, 'COMMITTED')`
                    ).bind(envelope.eventId, nextOff, orderId, `${idemKey}:orders.created`, JSON.stringify(envelope)),
                ]);

                if (failureMode === 'OUTBOX_CRASH') {
                    return jsonResp({
                        success: true,
                        async: true,
                        outboxPending: true,
                        orderId,
                        orderNumber,
                        correlationId,
                        idempotencyKey: idemKey,
                        status: 'CREATED',
                        message: 'Simulated publisher crash after D1 Outbox commit; run Outbox Relay to recover.',
                    }, 202, baseHeaders);
                }

                const sendOpts = failureMode === 'DELAYED_EVENT' ? { delaySeconds: 4 } : undefined;
                if (env.ORDERS_QUEUE) {
                    await env.ORDERS_QUEUE.send(envelope, sendOpts);
                    if (failureMode === 'DUPLICATE_EVENT') {
                        await env.ORDERS_QUEUE.send(envelope);
                    }
                    await db.prepare("UPDATE outbox_events SET status = 'PUBLISHED', published_at = CURRENT_TIMESTAMP WHERE id = ?")
                        .bind(outboxId).run();
                }

                return jsonResp({
                    success: true,
                    async: true,
                    orderId,
                    orderNumber,
                    correlationId,
                    idempotencyKey: idemKey,
                    status: 'CREATED',
                    totalAmount,
                    failureMode,
                }, 202, baseHeaders);
            }

            // -------- OUTBOX RELAY RECOVERY --------
            if (apiPath === '/outbox/relay' && method === 'POST') {
                if (!userId) return jsonResp({ error: 'Authentication required' }, 401, baseHeaders);
                const { results } = await db.prepare("SELECT * FROM outbox_events WHERE status = 'PENDING' ORDER BY created_at ASC LIMIT 20").all();
                let relayed = 0;
                for (const row of results || []) {
                    const envBody = JSON.parse(row.payload_json);
                    if (envBody.failureMode === 'OUTBOX_CRASH') envBody.failureMode = 'NONE';
                    envBody.attempt = Number(envBody.attempt || 1) + 1;
                    if (env.ORDERS_QUEUE) {
                        await env.ORDERS_QUEUE.send(envBody);
                    }
                    await db.prepare("UPDATE outbox_events SET status = 'PUBLISHED', published_at = CURRENT_TIMESTAMP WHERE id = ?").bind(row.id).run();
                    await db.prepare(
                        `INSERT INTO saga_traces (id, order_id, correlation_id, step, service_name, status, duration_ms, detail)
                         VALUES (?, ?, ?, 'OUTBOX_RECOVERY_RELAYED', 'edge-outbox-relay', 'PUBLISHED', 3, 'Relayed pending outbox event after recovery')`
                    ).bind(`tr-${crypto.randomUUID().slice(0, 12)}`, row.aggregate_id, row.correlation_id).run();
                    relayed++;
                }
                return jsonResp({ success: true, relayedCount: relayed }, 200, baseHeaders);
            }

            // -------- DEAD LETTER QUEUE & REPLAY --------
            if (apiPath === '/dlq' && method === 'GET') {
                const { results } = await db.prepare('SELECT * FROM dlq_events ORDER BY created_at DESC LIMIT 20').all();
                return jsonResp({ success: true, events: results || [] }, 200, baseHeaders);
            }

            const dlqReplay = apiPath.match(/^\/dlq\/([^/]+)\/replay$/);
            if (dlqReplay && method === 'POST') {
                if (!userId) return jsonResp({ error: 'Authentication required' }, 401, baseHeaders);
                const id = decodeURIComponent(dlqReplay[1]);
                const rec = await db.prepare('SELECT * FROM dlq_events WHERE id = ?').bind(id).first();
                if (!rec) return jsonResp({ error: 'DLQ record not found' }, 404, baseHeaders);
                const envBody = JSON.parse(rec.payload_json);
                envBody.failureMode = 'NONE';
                envBody.attempt = Number(envBody.attempt || 1) + 1;
                if (env.ORDERS_QUEUE) {
                    await env.ORDERS_QUEUE.send(envBody);
                }
                await db.prepare("UPDATE dlq_events SET status = 'REPLAYED' WHERE id = ?").bind(id).run();
                return jsonResp({ success: true, replayedId: id, aggregateId: rec.aggregate_id }, 200, baseHeaders);
            }

            // -------- LIVE OBSERVABILITY DASHBOARD (100% REAL QUERIED METRICS) --------
            if (apiPath === '/observability' && method === 'GET') {
                const [statusRows, outboxRows, dlqRow, compRow, traceRows, dedupRow] = await Promise.all([
                    db.prepare('SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status').all(),
                    db.prepare('SELECT status, COUNT(*) AS cnt FROM outbox_events GROUP BY status').all(),
                    db.prepare("SELECT COUNT(*) AS cnt FROM dlq_events WHERE status = 'DEAD_LETTERED'").first(),
                    db.prepare('SELECT COUNT(*) AS cnt FROM saga_traces WHERE compensation = 1').first(),
                    db.prepare('SELECT duration_ms, attempt, step, service_name, status, correlation_id, order_id, detail, created_at FROM saga_traces ORDER BY created_at DESC LIMIT 50').all(),
                    db.prepare("SELECT COUNT(*) AS cnt FROM saga_traces WHERE status = 'DEDUP_SKIPPED'").first(),
                ]);

                const ordersByStatus = {};
                for (const r of statusRows.results || []) ordersByStatus[r.status] = Number(r.cnt);
                const outbox = { PENDING: 0, PUBLISHED: 0, FAILED: 0 };
                for (const r of outboxRows.results || []) outbox[r.status] = Number(r.cnt);

                const traces = traceRows.results || [];
                const latStats = percentiles(traces.map(t => Number(t.duration_ms || 0)));
                const retriesTotal = traces.reduce((s, t) => s + Math.max(0, Number(t.attempt || 1) - 1), 0);

                return jsonResp({
                    success: true,
                    ordersByStatus,
                    outbox,
                    dlqDepth: Number(dlqRow?.cnt || 0),
                    compensationsExecuted: Number(compRow?.cnt || 0),
                    duplicatesSkipped: Number(dedupRow?.cnt || 0),
                    retriesObserved: retriesTotal,
                    measuredStageLatencyMs: latStats,
                    recentTraces: traces.slice(0, 15),
                }, 200, baseHeaders);
            }

            return jsonResp({ error: `Endpoint not found: ${apiPath}` }, 404, baseHeaders);
        } catch (err) {
            return jsonResp({ error: 'Internal server error' }, 500, baseHeaders);
        }
    },
};
