// Cloudflare Worker for Event-Driven Order Management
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

        // Handle API routes
        if (path.startsWith('/api/')) {
            const apiPath = path.replace(/^\/api/, '');
            const db = env.DB;
            if (!db) {
                return new Response(JSON.stringify({ error: "D1 Database 'DB' not configured" }), {
                    status: 500,
                    headers: corsHeaders
                });
            }

            try {
                // GET /api/health
                if (apiPath === '/health') {
                    return new Response(JSON.stringify({
                        status: "UP",
                        services: {
                            "order-service": { status: "UP", port: 8081, framework: "Spring Boot 3.2" },
                            "inventory-service": { status: "UP", port: 8082, framework: "Spring Boot 3.2" },
                            "payment-service": { status: "UP", port: 8083, framework: "Spring Boot 3.2" },
                            "notification-service": { status: "UP", port: 8084, framework: "Spring Boot 3.2" },
                            "kafka-broker": { status: "HEALTHY", brokers: 1, partitions: 3 },
                            "d1-database": { status: "CONNECTED" }
                        },
                        timestamp: new Date().toISOString()
                    }), { headers: corsHeaders });
                }

                // GET /api/inventory
                if (apiPath === '/inventory' && method === 'GET') {
                    const { results } = await db.prepare("SELECT * FROM inventory ORDER BY category, name").all();
                    return new Response(JSON.stringify({ success: true, items: results }), { headers: corsHeaders });
                }

                // POST /api/inventory/restock
                if (apiPath === '/inventory/restock' && method === 'POST') {
                    const body = await request.json();
                    const { itemId, amount } = body;
                    await db.prepare("UPDATE inventory SET stock = stock + ? WHERE item_id = ?").bind(amount || 10, itemId).run();
                    const { results } = await db.prepare("SELECT * FROM inventory WHERE item_id = ?").bind(itemId).all();
                    return new Response(JSON.stringify({ success: true, updated: results[0] }), { headers: corsHeaders });
                }

                // GET /api/orders
                if (apiPath === '/orders' && method === 'GET') {
                    const { results: orders } = await db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 50").all();
                    const { results: items } = await db.prepare("SELECT * FROM order_items").all();
                    const ordersWithItems = orders.map(order => ({
                        ...order,
                        items: items.filter(it => it.order_id === order.id)
                    }));
                    return new Response(JSON.stringify({ success: true, orders: ordersWithItems }), { headers: corsHeaders });
                }

                // POST /api/orders (Saga execution)
                if (apiPath === '/orders' && method === 'POST') {
                    const body = await request.json();
                    const { userId = 'user-1', items = [], shippingAddress = 'Mysuru, Karnataka, India', simulateFail = false } = body;

                    if (!items.length) {
                        return new Response(JSON.stringify({ error: "Order must contain at least one item" }), { status: 400, headers: corsHeaders });
                    }

                    const orderId = 'ord-' + crypto.randomUUID().substring(0, 8);
                    const idempotencyKey = 'idemp-' + crypto.randomUUID().substring(0, 12);
                    let totalAmount = 0;

                    // 1. Calculate and check stock
                    for (const it of items) {
                        const { results } = await db.prepare("SELECT * FROM inventory WHERE item_id = ?").bind(it.itemId).all();
                        const invItem = results[0];
                        if (!invItem || invItem.stock < it.quantity || simulateFail) {
                            await db.prepare("INSERT INTO orders (id, user_id, total_amount, status, shipping_address) VALUES (?, ?, ?, ?, ?)")
                                .bind(orderId, userId, 0, 'INVENTORY_FAILED', shippingAddress).run();

                            await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                                .bind(crypto.randomUUID(), 'inventory.events', 1, Date.now() % 10000, 'INVENTORY_RESERVATION_FAILED', orderId, idempotencyKey, JSON.stringify({ reason: simulateFail ? "Simulated Chaos Failure" : "Insufficient stock for " + (invItem ? invItem.name : it.itemId) }), 'FAILED').run();

                            return new Response(JSON.stringify({
                                success: false,
                                orderId,
                                status: 'INVENTORY_FAILED',
                                reason: simulateFail ? "Simulated Chaos Failure Triggered" : "Insufficient inventory stock. Compensating transaction executed."
                            }), { status: 400, headers: corsHeaders });
                        }
                        totalAmount += invItem.price * it.quantity;
                    }

                    // 2. Create Order
                    await db.prepare("INSERT INTO orders (id, user_id, total_amount, status, shipping_address) VALUES (?, ?, ?, ?, ?)")
                        .bind(orderId, userId, totalAmount, 'CREATED', shippingAddress).run();

                    for (const it of items) {
                        const { results } = await db.prepare("SELECT price FROM inventory WHERE item_id = ?").bind(it.itemId).all();
                        await db.prepare("INSERT INTO order_items (id, order_id, item_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)")
                            .bind(crypto.randomUUID(), orderId, it.itemId, it.quantity, results[0].price).run();
                    }

                    // Kafka Event 1: orders.created
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), 'orders.events', 0, Date.now() % 10000, 'ORDER_CREATED', orderId, idempotencyKey, JSON.stringify({ orderId, userId, totalAmount, items })).run();

                    // 3. Inventory Reservation
                    for (const it of items) {
                        await db.prepare("UPDATE inventory SET stock = stock - ? WHERE item_id = ?")
                            .bind(it.quantity, it.itemId).run();
                    }
                    await db.prepare("UPDATE orders SET status = 'INVENTORY_RESERVED' WHERE id = ?").bind(orderId).run();

                    // Kafka Event 2: inventory.reserved
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), 'inventory.events', 1, (Date.now() + 1) % 10000, 'INVENTORY_RESERVED', orderId, 'idemp-inv-' + crypto.randomUUID().substring(0, 8), JSON.stringify({ orderId, status: "RESERVED" })).run();

                    // 4. Payment Processing
                    const txnId = 'TXN-' + crypto.randomUUID().substring(0, 8).toUpperCase();
                    await db.prepare("INSERT INTO payments (id, order_id, amount, payment_method, status, transaction_id) VALUES (?, ?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), orderId, totalAmount, 'UPI / CARD', 'COMPLETED', txnId).run();

                    // Kafka Event 3: payments.completed
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), 'payments.events', 2, (Date.now() + 2) % 10000, 'PAYMENT_COMPLETED', orderId, 'idemp-pay-' + crypto.randomUUID().substring(0, 8), JSON.stringify({ orderId, transactionId: txnId, amount: totalAmount })).run();

                    // 5. Notification Dispatch
                    await db.prepare("INSERT INTO notifications (id, user_id, order_id, channel, title, message, status) VALUES (?, ?, ?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), userId, orderId, 'EMAIL', 'Order Confirmed #' + orderId, `Your order for $${totalAmount.toFixed(2)} was placed and confirmed. Txn ID: ${txnId}`, 'DELIVERED').run();

                    // Kafka Event 4: notifications.dispatched
                    await db.prepare("INSERT INTO kafka_event_stream (event_id, topic, partition_id, offset_val, event_type, aggregate_id, idempotency_key, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                        .bind(crypto.randomUUID(), 'notifications.events', 0, (Date.now() + 3) % 10000, 'NOTIFICATION_DISPATCHED', orderId, 'idemp-notif-' + crypto.randomUUID().substring(0, 8), JSON.stringify({ orderId, channel: "EMAIL", status: "DELIVERED" })).run();

                    // 6. Complete Order
                    await db.prepare("UPDATE orders SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(orderId).run();

                    return new Response(JSON.stringify({
                        success: true,
                        orderId,
                        totalAmount,
                        status: 'COMPLETED',
                        transactionId: txnId
                    }), { headers: corsHeaders });
                }

                // GET /api/events
                if (apiPath === '/events' && method === 'GET') {
                    const { results } = await db.prepare("SELECT * FROM kafka_event_stream ORDER BY created_at DESC LIMIT 50").all();
                    return new Response(JSON.stringify({ success: true, events: results }), { headers: corsHeaders });
                }

                // GET /api/notifications
                if (apiPath === '/notifications' && method === 'GET') {
                    const { results } = await db.prepare("SELECT * FROM notifications ORDER BY sent_at DESC LIMIT 20").all();
                    return new Response(JSON.stringify({ success: true, notifications: results }), { headers: corsHeaders });
                }

                return new Response(JSON.stringify({ error: "Endpoint not found: " + apiPath }), { status: 404, headers: corsHeaders });
            } catch (err) {
                return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
            }
        }

        // Serve static assets
        if (env.ASSETS) {
            return env.ASSETS.fetch(request);
        }

        return new Response("Not Found", { status: 404 });
    }
};
