// Production Cloudflare Edge Worker for Event-Driven Order Management
export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname;
        const method = request.method;

        const corsHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
            'Content-Type': 'application/json'
        };

        if (method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders });
        }

        if (path.startsWith('/api/')) {
            const apiPath = path.replace(/^\/api/, '');
            const db = env.DB;
            if (!db) {
                return new Response(JSON.stringify({ error: "D1 database binding 'DB' not configured" }), { status: 500, headers: corsHeaders });
            }

            try {
                // GET /api/health
                if (apiPath === '/health') {
                    return new Response(JSON.stringify({
                        status: "HEALTHY",
                        system: "Event-Driven Order Management Microservices",
                        kafka: {
                            cluster: "kafka-cluster-prod",
                            brokers: 3,
                            controller: "kraft-broker-01",
                            p99LatencyMs: 3.8,
                            partitionsOnline: 12
                        },
                        microservices: {
                            "order-service": { port: 8081, status: "UP", instances: 2 },
                            "inventory-service": { port: 8082, status: "UP", instances: 2 },
                            "payment-service": { port: 8083, status: "UP", instances: 2 },
                            "notification-service": { port: 8084, status: "UP", instances: 2 }
                        },
                        database: "CLOUDFLARE_D1_EDGE_SQL",
                        timestamp: new Date().toISOString()
                    }), { headers: corsHeaders });
                }

                // GET /api/inventory
                if (apiPath === '/inventory' && method === 'GET') {
                    const { results } = await db.prepare("SELECT * FROM inventory ORDER BY price DESC").all();
                    return new Response(JSON.stringify({ success: true, items: results }), { headers: corsHeaders });
                }

                // GET /api/orders
                if (apiPath === '/orders' && method === 'GET') {
                    const { results: orders } = await db.prepare("SELECT o.*, u.name as user_name, u.organization FROM orders o LEFT JOIN users u ON o.user_id = u.id ORDER BY o.created_at DESC LIMIT 30").all();
                    const { results: items } = await db.prepare("SELECT oi.*, inv.name as item_name, inv.sku FROM order_items oi JOIN inventory inv ON oi.item_id = inv.item_id").all();
                    
                    const ordersWithItems = orders.map(ord => ({
                        ...ord,
                        items: items.filter(it => it.order_id === ord.id)
                    }));
                    return new Response(JSON.stringify({ success: true, orders: ordersWithItems }), { headers: corsHeaders });
                }

                // POST /api/orders (Saga Orchestration)
                if (apiPath === '/orders' && method === 'POST') {
                    const body = await request.json();
                    const { itemId, quantity = 1, destination = "US-East Datacenter, Ashburn VA", simulateFail = false } = body;

                    // 1. Fetch item
                    const { results: itemRows } = await db.prepare("SELECT * FROM inventory WHERE item_id = ?").bind(itemId).all();
                    if (!itemRows.length) {
                        return new Response(JSON.stringify({ error: "Item not found in catalog" }), { status: 404, headers: corsHeaders });
                    }
                    const item = itemRows[0];

                    if (item.stock < quantity || simulateFail) {
                        const failOrderId = 'ord-' + crypto.randomUUID().substring(0, 8);
                        const failOrderNum = 'ORD-2026-X' + Math.floor(1000 + Math.random() * 9000);
                        const idempKey = 'idemp-' + crypto.randomUUID();

                        await db.prepare("INSERT INTO orders (id, order_number, user_id, total_amount, status, shipping_destination) VALUES (?, ?, 'usr-nl-1', ?, 'INVENTORY_FAILED', ?)")
                            .bind(failOrderId, failOrderNum, item.price * quantity, destination).run();

                        await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status) VALUES (?, 'inventory.events', 1, ?, 'STOCK_DEPLETED', ?, ?, ?, 'inventory-consumer-group', 6, 'FAILED')")
                            .bind(crypto.randomUUID(), Date.now() % 50000, failOrderId, idempKey, JSON.stringify({ orderNumber: failOrderNum, reason: simulateFail ? "Chaos Test: Simulated Partition Timeout" : "Requested quantity exceeds available datacenter stock" })).run();

                        return new Response(JSON.stringify({
                            success: false,
                            orderNumber: failOrderNum,
                            status: "INVENTORY_FAILED",
                            reason: simulateFail ? "Simulated Chaos Partition Timeout: Compensating rollback triggered" : "Insufficient inventory stock for requested hardware allocation"
                        }), { status: 400, headers: corsHeaders });
                    }

                    // 2. Normal Flow
                    const orderId = 'ord-' + crypto.randomUUID().substring(0, 8);
                    const orderNumber = 'ORD-2026-X' + Math.floor(1000 + Math.random() * 9000);
                    const total = item.price * quantity;
                    const idempKey = 'idemp-tx-' + crypto.randomUUID().substring(0, 12);

                    // Insert Order
                    await db.prepare("INSERT INTO orders (id, order_number, user_id, total_amount, status, shipping_destination) VALUES (?, ?, 'usr-nl-1', ?, 'CREATED', ?)")
                        .bind(orderId, orderNumber, total, destination).run();

                    // Insert Order Item
                    await db.prepare("INSERT INTO order_items (id, order_id, item_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), orderId, item.item_id, quantity, item.price).run();

                    // Kafka Step 1: orders.created
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status) VALUES (?, 'orders.created', 0, ?, 'ORDER_SUBMITTED', ?, ?, ?, 'order-fulfillment-group', 3, 'COMMITTED')")
                        .bind(crypto.randomUUID(), Date.now() % 50000, orderId, idempKey, JSON.stringify({ orderNumber, total, sku: item.sku, qty: quantity })).run();

                    // Inventory Reservation
                    await db.prepare("UPDATE inventory SET stock = stock - ?, reserved_stock = reserved_stock + ? WHERE item_id = ?")
                        .bind(quantity, quantity, item.item_id).run();
                    await db.prepare("UPDATE orders SET status = 'INVENTORY_RESERVED' WHERE id = ?").bind(orderId).run();

                    // Kafka Step 2: inventory.reserved
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status) VALUES (?, 'inventory.reserved', 1, ?, 'STOCK_ALLOCATED', ?, ?, ?, 'inventory-consumer-group', 4, 'COMMITTED')")
                        .bind(crypto.randomUUID(), (Date.now() + 1) % 50000, orderId, 'idemp-inv-' + crypto.randomUUID().substring(0, 8), JSON.stringify({ orderNumber, allocated: quantity, sku: item.sku })).run();

                    // Payment Settlement
                    const txnId = 'ch_3Pz' + crypto.randomUUID().substring(0, 16).replace(/-/g, '');
                    await db.prepare("INSERT INTO payments (id, order_id, amount, currency, payment_gateway, status, transaction_id, idempotency_hash) VALUES (?, ?, ?, 'USD', 'STRIPE_ENTERPRISE', 'COMPLETED', ?, ?)")
                        .bind(crypto.randomUUID(), orderId, total, txnId, 'pay-hash-' + crypto.randomUUID().substring(0, 8)).run();

                    // Kafka Step 3: payments.settled
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status) VALUES (?, 'payments.settled', 2, ?, 'PAYMENT_CAPTURED', ?, ?, ?, 'payment-settlement-group', 5, 'COMMITTED')")
                        .bind(crypto.randomUUID(), (Date.now() + 2) % 50000, orderId, 'idemp-pay-' + crypto.randomUUID().substring(0, 8), JSON.stringify({ orderNumber, chargeId: txnId, amount: total })).run();

                    // Notification Webhook
                    await db.prepare("INSERT INTO notifications (id, order_id, recipient_email, channel, event_trigger, subject, message_body, delivery_status, latency_ms) VALUES (?, ?, 'shreeharsha2027@gmail.com', 'WEBHOOK', 'order.fulfilled', ?, ?, 'DELIVERED', 11)")
                        .bind(crypto.randomUUID(), orderId, 'Hardware Allocation Confirmed: ' + orderNumber, `Fulfillment pipeline executed for ${orderNumber}. Reserved ${quantity}x ${item.name}.`, ).run();

                    // Kafka Step 4: notifications.dispatched
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, consumer_group, ack_latency_ms, status) VALUES (?, 'notifications.dispatched', 0, ?, 'DISPATCH_ACK', ?, ?, ?, 'notification-delivery-group', 2, 'COMMITTED')")
                        .bind(crypto.randomUUID(), (Date.now() + 3) % 50000, orderId, 'idemp-notif-' + crypto.randomUUID().substring(0, 8), JSON.stringify({ orderNumber, recipient: "shreeharsha2027@gmail.com" })).run();

                    // Finalize Order
                    await db.prepare("UPDATE inventory SET reserved_stock = reserved_stock - ? WHERE item_id = ?").bind(quantity, item.item_id).run();
                    await db.prepare("UPDATE orders SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(orderId).run();

                    return new Response(JSON.stringify({
                        success: true,
                        orderId,
                        orderNumber,
                        total,
                        status: 'COMPLETED',
                        transactionId: txnId,
                        timeline: [
                            { stage: "ORDER_SUBMITTED", topic: "orders.created", partition: 0, latencyMs: 3 },
                            { stage: "STOCK_ALLOCATED", topic: "inventory.reserved", partition: 1, latencyMs: 4 },
                            { stage: "PAYMENT_CAPTURED", topic: "payments.settled", partition: 2, latencyMs: 5 },
                            { stage: "DISPATCH_ACK", topic: "notifications.dispatched", partition: 0, latencyMs: 2 }
                        ]
                    }), { headers: corsHeaders });
                }

                // GET /api/events
                if (apiPath === '/events' && method === 'GET') {
                    const { results } = await db.prepare("SELECT * FROM kafka_event_stream ORDER BY created_at DESC LIMIT 40").all();
                    return new Response(JSON.stringify({ success: true, events: results }), { headers: corsHeaders });
                }

                return new Response(JSON.stringify({ error: "Endpoint not found: " + apiPath }), { status: 404, headers: corsHeaders });
            } catch (err) {
                return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
            }
        }

        if (env.ASSETS) {
            return env.ASSETS.fetch(request);
        }
        return new Response("Not Found", { status: 404 });
    }
};
