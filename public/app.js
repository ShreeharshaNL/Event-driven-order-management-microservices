// Frontend logic for Nexus Order Management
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
        console.error("Failed to load inventory:", e);
    }
}

function renderInventory() {
    const container = document.getElementById('catalogList');
    if (!inventory.length) {
        container.innerHTML = `<div class="text-zinc-600 text-center py-6 font-mono text-xs">No catalog items found.</div>`;
        return;
    }

    if (!selectedItemId) {
        selectedItemId = inventory[0].item_id;
    }

    container.innerHTML = inventory.map(item => {
        const isSelected = item.item_id === selectedItemId;
        return `
            <div onclick="selectItem('${item.item_id}')" class="p-3.5 rounded-lg border cursor-pointer transition ${isSelected ? 'border-zinc-400 bg-zinc-850/90' : 'border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700'}">
                <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                    <div class="font-medium text-xs text-white">${item.name}</div>
                    <div class="font-mono text-xs text-zinc-200 font-semibold">$${Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                </div>
                <div class="mt-1 text-[11px] text-zinc-400 font-mono">${item.specs || item.category}</div>
                <div class="mt-2.5 flex items-center justify-between text-[11px] font-mono text-zinc-500 pt-2 border-t border-zinc-800/50">
                    <span>SKU: ${item.sku}</span>
                    <span class="${item.stock > 0 ? 'text-emerald-400' : 'text-red-400'} font-medium">${item.stock} Units Available</span>
                </div>
            </div>
        `;
    }).join('');
}

window.selectItem = function(id) {
    selectedItemId = id;
    renderInventory();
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
        tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-zinc-600">No events found in commit stream.</td></tr>`;
        return;
    }

    tbody.innerHTML = events.map(e => `
        <tr class="hover:bg-zinc-850/40">
            <td class="py-2.5 px-3 text-zinc-300 font-medium">${e.topic}</td>
            <td class="py-2.5 px-3 text-zinc-100 font-semibold">${e.event_type}</td>
            <td class="py-2.5 px-3 text-zinc-500">P[${e.partition_id}] / #${e.offset_val}</td>
            <td class="py-2.5 px-3 text-zinc-400 truncate max-w-[130px]" title="${e.idempotency_key}">${e.idempotency_key}</td>
            <td class="py-2.5 px-3 text-zinc-400 truncate max-w-[220px]" title="${e.payload.replace(/"/g, '&quot;')}">${e.payload}</td>
            <td class="py-2.5 px-3 text-zinc-500">${e.ack_latency_ms || 4}ms</td>
            <td class="py-2.5 px-3">
                <span class="px-1.5 py-0.5 rounded text-[10px] ${e.status === 'COMMITTED' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}">
                    ${e.status}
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
        container.innerHTML = `<div class="text-zinc-600 text-center py-4 font-mono text-xs">No orders recorded yet.</div>`;
        return;
    }

    container.innerHTML = orders.map(o => `
        <div class="p-3 bg-zinc-950/80 rounded-lg border border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
                <div class="font-semibold text-white">${o.order_number || o.id}</div>
                <div class="text-zinc-500 text-[11px] mt-0.5">${o.organization || 'Internal Core'} &bull; ${o.shipping_destination}</div>
            </div>
            <div class="flex items-center space-x-3 sm:text-right">
                <div class="font-bold text-zinc-200">$${Number(o.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <span class="px-2 py-0.5 rounded text-[10px] ${o.status === 'COMPLETED' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}">
                    ${o.status}
                </span>
            </div>
        </div>
    `).join('');
}

document.getElementById('triggerOrderBtn').addEventListener('click', async () => {
    if (!selectedItemId) return;

    const btn = document.getElementById('triggerOrderBtn');
    const chaos = document.getElementById('chaosToggle').checked;
    const trace = document.getElementById('sagaTraceContainer');
    const badge = document.getElementById('sagaStatusBadge');

    btn.disabled = true;
    badge.innerText = "ORCHESTRATING";
    badge.className = "text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-700 text-white animate-pulse";
    trace.innerHTML = `<div class="text-zinc-400">[0ms] POST /api/orders &rarr; OrderService.createOrder() initiated</div>`;

    try {
        const res = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                itemId: selectedItemId,
                quantity: 1,
                destination: "Equinix DC11, Ashburn VA, Bay 14",
                simulateFail: chaos
            })
        });

        const data = await res.json();

        if (data.success) {
            trace.innerHTML += `
                <div class="text-zinc-300">[14ms] Persisted Order: ${data.orderNumber} (State: CREATED)</div>
                <div class="text-zinc-400">[28ms] Produced Kafka Event &rarr; orders.created [P0 / ACK]</div>
                <div class="text-zinc-300">[42ms] Inventory Consumer: Stock deducted & reserved</div>
                <div class="text-zinc-400">[56ms] Produced Kafka Event &rarr; inventory.reserved [P1 / ACK]</div>
                <div class="text-zinc-300">[74ms] Payment Gateway: Captured ${data.transactionId}</div>
                <div class="text-zinc-400">[88ms] Produced Kafka Event &rarr; payments.settled [P2 / ACK]</div>
                <div class="text-zinc-300">[102ms] Dispatch Webhook &bull; Recipient: shreeharsha2027@gmail.com</div>
                <div class="text-emerald-400 font-semibold mt-2">[118ms] SAGA COMPLETED &bull; Order ${data.orderNumber} Committed</div>
            `;
            badge.innerText = "COMMITTED";
            badge.className = "text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20";
        } else {
            trace.innerHTML += `
                <div class="text-red-400">[32ms] ERROR: ${data.reason}</div>
                <div class="text-zinc-400">[45ms] Produced Kafka DLQ Event &rarr; inventory.events (STOCK_DEPLETED)</div>
                <div class="text-red-300 font-semibold mt-2">[60ms] SAGA COMPENSATED &bull; Order status set to CANCELLED</div>
            `;
            badge.innerText = "FAILED (ROLLBACK)";
            badge.className = "text-[10px] font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20";
        }

        await fetchInventory();
        await fetchEvents();
        await fetchOrders();
    } catch (e) {
        trace.innerHTML += `<div class="text-red-400">Request Error: ${e.message}</div>`;
    } finally {
        btn.disabled = false;
    }
});

document.getElementById('refreshEventsBtn').addEventListener('click', fetchEvents);

// Init
fetchInventory();
fetchEvents();
fetchOrders();
