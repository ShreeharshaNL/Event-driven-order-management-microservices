// Front-end interactive script for Event-Driven Order Management
let inventory = [];
let selectedItemId = null;

async function fetchInventory() {
    try {
        const res = await fetch('/api/inventory');
        const data = await res.json();
        if (data.success) {
            inventory = data.items;
            renderInventory();
        }
    } catch (e) {
        console.error("Failed to fetch inventory:", e);
    }
}

function renderInventory() {
    const container = document.getElementById('catalogList');
    if (!inventory.length) {
        container.innerHTML = `<div class="text-center py-8 text-slate-500 col-span-2">No items in inventory.</div>`;
        return;
    }

    if (!selectedItemId) {
        selectedItemId = inventory[0].item_id;
    }

    container.innerHTML = inventory.map(item => {
        const isSelected = item.item_id === selectedItemId;
        return `
            <div onclick="selectItem('${item.item_id}')" class="p-3.5 rounded-xl border cursor-pointer transition ${isSelected ? 'border-orange-500 bg-orange-950/20' : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'}">
                <div class="flex items-start justify-between">
                    <div>
                        <div class="font-semibold text-sm text-white">${item.name}</div>
                        <div class="text-xs text-slate-400 font-mono mt-0.5">SKU: ${item.sku} &bull; ${item.category}</div>
                    </div>
                    <span class="text-sm font-bold text-orange-400">$${item.price.toFixed(2)}</span>
                </div>
                <div class="mt-3 flex items-center justify-between text-xs">
                    <span class="px-2 py-0.5 rounded ${item.stock > 10 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'} font-mono">
                        ${item.stock} in stock
                    </span>
                    <button onclick="event.stopPropagation(); restockItem('${item.item_id}')" class="text-[11px] text-slate-400 hover:text-white underline">
                        + Restock (+10)
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

window.selectItem = function(id) {
    selectedItemId = id;
    renderInventory();
};

window.restockItem = async function(id) {
    try {
        await fetch('/api/inventory/restock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ itemId: id, amount: 10 })
        });
        await fetchInventory();
    } catch (e) {
        alert("Restock error: " + e.message);
    }
};

async function fetchEvents() {
    try {
        const res = await fetch('/api/events');
        const data = await res.json();
        if (data.success) {
            renderEvents(data.events);
        }
    } catch (e) {
        console.error("Failed to fetch events:", e);
    }
}

function renderEvents(events) {
    const tbody = document.getElementById('eventsTableBody');
    if (!events.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-500">No events in Kafka event bus yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = events.map(e => `
        <tr class="hover:bg-slate-800/40">
            <td class="py-2.5 px-4 text-orange-400 font-semibold">${e.topic}</td>
            <td class="py-2.5 px-4 font-bold text-slate-200">${e.event_type}</td>
            <td class="py-2.5 px-4 text-slate-400">P[${e.partition_id}] / #${e.offset_val}</td>
            <td class="py-2.5 px-4 text-blue-400">${e.aggregate_id}</td>
            <td class="py-2.5 px-4 text-slate-400 truncate max-w-[120px]" title="${e.idempotency_key}">${e.idempotency_key}</td>
            <td class="py-2.5 px-4 text-slate-300 truncate max-w-[200px]" title="${e.payload.replace(/"/g, '&quot;')}">${e.payload}</td>
            <td class="py-2.5 px-4">
                <span class="px-2 py-0.5 rounded text-[10px] ${e.status === 'FAILED' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'}">
                    ${e.status || 'ACK'}
                </span>
            </td>
        </tr>
    `).join('');
}

async function fetchOrders() {
    try {
        const res = await fetch('/api/orders');
        const data = await res.json();
        if (data.success) {
            renderOrders(data.orders);
        }
    } catch (e) {
        console.error("Failed to fetch orders:", e);
    }
}

function renderOrders(orders) {
    const container = document.getElementById('ordersList');
    if (!orders.length) {
        container.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">No orders recorded yet.</div>`;
        return;
    }

    container.innerHTML = orders.map(o => `
        <div class="p-3 bg-slate-950/60 rounded-xl border border-slate-800/80 flex items-center justify-between text-xs">
            <div>
                <div class="font-bold text-white">${o.id}</div>
                <div class="text-slate-400 text-[11px] font-mono mt-0.5">${new Date(o.created_at).toLocaleTimeString()} &bull; ${o.shipping_address}</div>
            </div>
            <div class="text-right">
                <div class="font-bold text-emerald-400">$${Number(o.total_amount).toFixed(2)}</div>
                <span class="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-mono ${o.status === 'COMPLETED' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}">
                    ${o.status}
                </span>
            </div>
        </div>
    `).join('');
}

async function fetchNotifications() {
    try {
        const res = await fetch('/api/notifications');
        const data = await res.json();
        if (data.success) {
            renderNotifications(data.notifications);
        }
    } catch (e) {
        console.error("Failed to fetch notifications:", e);
    }
}

function renderNotifications(notifs) {
    const container = document.getElementById('notificationsList');
    if (!notifs.length) {
        container.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">No notifications yet.</div>`;
        return;
    }

    container.innerHTML = notifs.map(n => `
        <div class="p-3 bg-slate-950/60 rounded-xl border border-slate-800/80 text-xs space-y-1">
            <div class="flex items-center justify-between font-semibold">
                <span class="text-amber-400">${n.title}</span>
                <span class="text-slate-500 text-[10px] font-mono">${new Date(n.sent_at).toLocaleTimeString()}</span>
            </div>
            <p class="text-slate-300 text-[11px]">${n.message}</p>
        </div>
    `).join('');
}

// Trigger Saga Order
document.getElementById('placeOrderBtn').addEventListener('click', async () => {
    if (!selectedItemId) {
        alert("Please select an item to purchase.");
        return;
    }

    const btn = document.getElementById('placeOrderBtn');
    const chaos = document.getElementById('chaosToggle').checked;
    const trace = document.getElementById('sagaTraceContainer');
    const badge = document.getElementById('sagaStatusBadge');

    btn.disabled = true;
    badge.innerText = "Orchestrating Saga...";
    badge.className = "text-[11px] font-mono px-2 py-0.5 rounded bg-blue-500/20 text-blue-400 animate-pulse";
    trace.innerHTML = `<div class="text-blue-400">[0ms] Initiating Order Placement via POST /api/orders...</div>`;

    try {
        const res = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                userId: 'user-1',
                shippingAddress: 'Mysuru, Karnataka, India',
                items: [{ itemId: selectedItemId, quantity: 1 }],
                simulateFail: chaos
            })
        });

        const data = await res.json();

        if (data.success) {
            trace.innerHTML += `
                <div class="text-emerald-400">[12ms] Order Record Created: ${data.orderId} (Status: CREATED)</div>
                <div class="text-orange-400">[28ms] Kafka Event Emitted: orders.events (ORDER_CREATED)</div>
                <div class="text-emerald-400">[45ms] Inventory Service: Stock reserved successfully</div>
                <div class="text-orange-400">[60ms] Kafka Event Emitted: inventory.events (INVENTORY_RESERVED)</div>
                <div class="text-purple-400">[82ms] Payment Service: Processed Txn ${data.transactionId}</div>
                <div class="text-orange-400">[98ms] Kafka Event Emitted: payments.events (PAYMENT_COMPLETED)</div>
                <div class="text-amber-400">[115ms] Notification Service: Confirmation email sent</div>
                <div class="text-emerald-400 font-bold">[130ms] SAGA COMPLETED &radic; Order ${data.orderId} Finalized</div>
            `;
            badge.innerText = "Saga Completed";
            badge.className = "text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400";
        } else {
            trace.innerHTML += `
                <div class="text-red-400">[35ms] SAGA FAILED: ${data.reason}</div>
                <div class="text-red-300">[50ms] Triggering Compensating Transaction: Order Marked CANCELLED</div>
                <div class="text-orange-400">[70ms] Kafka Event Emitted: inventory.events (INVENTORY_RESERVATION_FAILED)</div>
            `;
            badge.innerText = "Saga Failed (Compensated)";
            badge.className = "text-[11px] font-mono px-2 py-0.5 rounded bg-red-500/20 text-red-400";
        }

        await fetchInventory();
        await fetchEvents();
        await fetchOrders();
        await fetchNotifications();
    } catch (e) {
        trace.innerHTML += `<div class="text-red-400">Request Error: ${e.message}</div>`;
    } finally {
        btn.disabled = false;
    }
});

document.getElementById('refreshInventoryBtn').addEventListener('click', fetchInventory);
document.getElementById('refreshEventsBtn').addEventListener('click', fetchEvents);

// Initial Load
fetchInventory();
fetchEvents();
fetchOrders();
fetchNotifications();
