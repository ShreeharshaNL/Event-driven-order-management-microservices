// Frontend interactive logic for Nexus Order Management Engine
let inventory = [];
let selectedItemId = null;
let orderQuantity = 1;
let currentFilter = 'ALL';

// Mouse tracking for 21st.dev Spotlight Effect
function setupSpotlightListeners() {
    document.querySelectorAll('.spotlight-card').forEach(card => {
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            card.style.setProperty('--mouse-x', `${x}px`);
            card.style.setProperty('--mouse-y', `${y}px`);
        });
    });
}

// Fetch Catalog Inventory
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

// Render Catalog with Category Filter
function renderInventory() {
    const container = document.getElementById('catalogList');
    let filtered = inventory;
    if (currentFilter === 'ACCELERATOR') {
        filtered = inventory.filter(i => i.category.toLowerCase().includes('accelerator') || i.name.toLowerCase().includes('h100') || i.name.toLowerCase().includes('l40s'));
    } else if (currentFilter === 'COMPUTE') {
        filtered = inventory.filter(i => i.category.toLowerCase().includes('server') || i.name.toLowerCase().includes('poweredge') || i.name.toLowerCase().includes('switch'));
    }

    if (!filtered.length) {
        container.innerHTML = `<div class="col-span-2 text-cyan-400/60 text-center py-8 font-mono text-xs">No catalog items found in category.</div>`;
        return;
    }

    if (!selectedItemId || !inventory.find(i => i.item_id === selectedItemId)) {
        selectedItemId = filtered[0].item_id;
    }

    container.innerHTML = filtered.map(item => {
        const isSelected = item.item_id === selectedItemId;
        return `
            <div onclick="selectItem('${item.item_id}')" class="spotlight-card p-4 rounded-xl cursor-pointer transition-all ${isSelected ? 'border-cyan-400 bg-navy-850 shadow-[0_0_20px_rgba(0,240,255,0.25)]' : 'border-cyan-500/20 bg-navy-950/70 hover:border-cyan-400/50'}">
                <div class="flex items-start justify-between gap-2">
                    <div>
                        <span class="text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${isSelected ? 'bg-cyan-400 text-navy-950' : 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'}">
                            ${item.sku}
                        </span>
                        <h4 class="font-bold text-sm text-white mt-1.5 leading-snug">${item.name}</h4>
                    </div>
                    <div class="font-mono text-sm text-cyan-300 font-extrabold whitespace-nowrap">$${Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 0 })}</div>
                </div>

                <p class="mt-2 text-xs text-slate-300 font-mono">${item.specs || item.category}</p>

                <div class="mt-3 pt-2.5 border-t border-cyan-500/15 flex items-center justify-between text-[11px] font-mono">
                    <span class="text-slate-400">Stock Available:</span>
                    <span class="${item.stock > 0 ? 'text-emerald-400' : 'text-red-400'} font-bold flex items-center">
                        <span class="h-1.5 w-1.5 rounded-full ${item.stock > 0 ? 'bg-emerald-400' : 'bg-red-400'} mr-1.5"></span>
                        ${item.stock} Units
                    </span>
                </div>
            </div>
        `;
    }).join('');

    setupSpotlightListeners();
    updateSelectedPreview();
}

window.filterCatalog = function(cat) {
    currentFilter = cat;
    document.querySelectorAll('.cat-pill').forEach(btn => {
        if (btn.innerText === cat || (cat === 'ALL' && btn.innerText === 'ALL')) {
            btn.className = "cat-pill active px-2.5 py-1 rounded bg-cyan-500/20 text-cyan-300 font-semibold border border-cyan-500/30";
        } else {
            btn.className = "cat-pill px-2.5 py-1 rounded text-slate-400 hover:text-white transition";
        }
    });
    renderInventory();
};

window.selectItem = function(id) {
    selectedItemId = id;
    renderInventory();
};

window.adjustQuantity = function(delta) {
    const item = inventory.find(i => i.item_id === selectedItemId);
    const max = item ? item.stock : 10;
    orderQuantity = Math.max(1, Math.min(max, orderQuantity + delta));
    document.getElementById('orderQuantityDisplay').innerText = orderQuantity;
    updateSelectedPreview();
};

function updateSelectedPreview() {
    const item = inventory.find(i => i.item_id === selectedItemId);
    const container = document.getElementById('selectedItemPreview');
    const priceDisplay = document.getElementById('totalOrderPrice');

    if (!item) {
        container.innerHTML = `<div class="text-slate-500 text-xs">No item selected.</div>`;
        return;
    }

    const total = item.price * orderQuantity;
    priceDisplay.innerText = `$${Number(total).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    container.innerHTML = `
        <div class="flex items-center justify-between text-xs font-mono">
            <span class="text-cyan-400 font-bold">${item.sku}</span>
            <span class="text-emerald-400 font-semibold">${item.stock} in inventory</span>
        </div>
        <div class="font-bold text-white text-sm">${item.name}</div>
        <div class="text-xs text-slate-400 font-mono">${item.specs || item.category}</div>
        <div class="text-[11px] text-cyan-300 font-mono pt-1 border-t border-cyan-500/20 flex justify-between">
            <span>Unit Price: $${Number(item.price).toLocaleString()}</span>
            <span>Allocating: ${orderQuantity}x</span>
        </div>
    `;
}

// Fetch Kafka Events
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
        tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-500">No events found in commit stream.</td></tr>`;
        return;
    }

    tbody.innerHTML = events.map(e => `
        <tr class="hover:bg-cyan-500/5 transition">
            <td class="py-2.5 px-3 text-cyan-300 font-semibold">${e.topic}</td>
            <td class="py-2.5 px-3 text-white font-bold">${e.event_type}</td>
            <td class="py-2.5 px-3 text-slate-400">P[${e.partition_id}] / #${e.offset_val}</td>
            <td class="py-2.5 px-3 text-cyan-400/80 truncate max-w-[140px]" title="${e.idempotency_key}">${e.idempotency_key}</td>
            <td class="py-2.5 px-3 text-slate-300 truncate max-w-[240px]" title="${e.payload.replace(/"/g, '&quot;')}">${e.payload}</td>
            <td class="py-2.5 px-3 text-emerald-400">${e.ack_latency_ms || 4}ms</td>
            <td class="py-2.5 px-3">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${e.status === 'COMMITTED' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}">
                    ${e.status}
                </span>
            </td>
        </tr>
    `).join('');
}

// Fetch Orders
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
    document.getElementById('orderCountBadge').innerText = `${orders.length} Records`;
    if (!orders.length) {
        container.innerHTML = `<div class="text-slate-500 text-center py-4 font-mono text-xs">No orders recorded yet.</div>`;
        return;
    }

    container.innerHTML = orders.map(o => `
        <div class="p-3 bg-navy-950 rounded-xl border border-cyan-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:border-cyan-400/40 transition">
            <div>
                <div class="font-bold text-white text-xs font-mono">${o.order_number || o.id}</div>
                <div class="text-slate-400 text-[11px] mt-0.5 font-mono">${o.shipping_destination}</div>
            </div>
            <div class="flex items-center space-x-3 sm:text-right font-mono">
                <div class="font-extrabold text-cyan-300 text-xs">$${Number(o.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${o.status === 'COMPLETED' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}">
                    ${o.status}
                </span>
            </div>
        </div>
    `).join('');
}

// Step-by-Step Animated Saga Orchestration
document.getElementById('triggerOrderBtn').addEventListener('click', async () => {
    if (!selectedItemId) return;

    const btn = document.getElementById('triggerOrderBtn');
    const chaos = document.getElementById('chaosToggle').checked;
    const trace = document.getElementById('sagaTraceContainer');
    const badge = document.getElementById('sagaStatusBadge');
    const destination = document.getElementById('datacenterSelector').value;

    btn.disabled = true;
    badge.innerText = "SAGA ORCHESTRATING";
    badge.className = "text-[11px] font-mono px-2.5 py-1 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold animate-pulse";

    // Reset flowchart nodes
    for (let i = 1; i <= 4; i++) {
        const node = document.getElementById(`sagaNode${i}`);
        const status = document.getElementById(`node${i}Status`);
        node.className = "p-4 rounded-xl border border-cyan-500/20 bg-navy-950/80 transition-all duration-300 space-y-2";
        status.innerText = "Queued";
        status.className = "text-slate-500 font-semibold";
    }

    // Step 1: Order Svc
    document.getElementById('sagaNode1').className = "p-4 rounded-xl border-cyan-400 bg-navy-850 shadow-[0_0_20px_rgba(0,240,255,0.3)] transition-all duration-300 space-y-2";
    document.getElementById('node1Status').innerText = "Processing...";
    document.getElementById('node1Status').className = "text-cyan-400 font-semibold animate-pulse";
    trace.innerHTML = `<div class="text-cyan-300">[0ms] POST /api/orders &rarr; OrderService.createOrder() initiated [Target: ${destination}]</div>`;

    await new Promise(r => setTimeout(r, 400));
    document.getElementById('node1Status').innerText = "Committed";
    document.getElementById('node1Status').className = "text-emerald-400 font-semibold";
    trace.innerHTML += `<div class="text-slate-300">[12ms] Kafka Producer: Published event <strong class="text-cyan-300">orders.created</strong> to Partition 0. Idempotency Key verified.</div>`;

    // Step 2: Inventory Svc
    document.getElementById('sagaNode2').className = "p-4 rounded-xl border-amber-400 bg-navy-850 shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-all duration-300 space-y-2";
    document.getElementById('node2Status').innerText = "Reserving...";
    document.getElementById('node2Status').className = "text-amber-400 font-semibold animate-pulse";
    trace.innerHTML += `<div class="text-amber-300">[45ms] InventoryConsumerGroup: Consuming orders.created &rarr; Acquiring row locks...</div>`;

    try {
        const res = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                itemId: selectedItemId,
                quantity: orderQuantity,
                destination: destination,
                simulateFail: chaos
            })
        });

        const data = await res.json();

        if (data.success) {
            document.getElementById('node2Status').innerText = "Reserved";
            document.getElementById('node2Status').className = "text-emerald-400 font-semibold";
            trace.innerHTML += `<div class="text-slate-300">[82ms] Kafka Producer: Published event <strong class="text-amber-300">inventory.reserved</strong> to Partition 1. Stock deducted.</div>`;

            // Step 3: Payment Svc
            await new Promise(r => setTimeout(r, 350));
            document.getElementById('sagaNode3').className = "p-4 rounded-xl border-blue-400 bg-navy-850 shadow-[0_0_20px_rgba(59,130,246,0.3)] transition-all duration-300 space-y-2";
            document.getElementById('node3Status').innerText = "Settling...";
            document.getElementById('node3Status').className = "text-blue-400 font-semibold animate-pulse";
            trace.innerHTML += `<div class="text-blue-300">[110ms] PaymentConsumerGroup: Capturing charge &rarr; Stripe Enterprise idempotency hash settled.</div>`;

            await new Promise(r => setTimeout(r, 350));
            document.getElementById('node3Status').innerText = "Captured";
            document.getElementById('node3Status').className = "text-emerald-400 font-semibold";
            trace.innerHTML += `<div class="text-slate-300">[142ms] Kafka Producer: Published event <strong class="text-blue-300">payments.settled</strong> to Partition 2.</div>`;

            // Step 4: Notification Svc
            await new Promise(r => setTimeout(r, 350));
            document.getElementById('sagaNode4').className = "p-4 rounded-xl border-emerald-400 bg-navy-850 shadow-[0_0_20px_rgba(16,185,129,0.3)] transition-all duration-300 space-y-2";
            document.getElementById('node4Status').innerText = "Dispatched";
            document.getElementById('node4Status').className = "text-emerald-400 font-semibold";
            trace.innerHTML += `<div class="text-emerald-400 font-bold">[180ms] NotificationService: Webhook ACK received &rarr; SAGA FULLY COMMITTED (Order: ${data.orderNumber})</div>`;

            badge.innerText = "SAGA COMMITTED";
            badge.className = "text-[11px] font-mono px-2.5 py-1 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold";
        } else {
            // Chaos / Failure Rollback
            document.getElementById('sagaNode2').className = "p-4 rounded-xl border-red-500 bg-red-950/40 shadow-[0_0_25px_rgba(239,68,68,0.4)] transition-all duration-300 space-y-2";
            document.getElementById('node2Status').innerText = "FAILED";
            document.getElementById('node2Status').className = "text-red-400 font-bold";

            trace.innerHTML += `<div class="text-red-400 font-bold">[75ms] EXCEPTION: ${data.reason}</div>`;
            trace.innerHTML += `<div class="text-red-300 font-mono">[80ms] Compensating Transaction: Emitted STOCK_DEPLETED event &rarr; Rolling back Order to INVENTORY_FAILED.</div>`;

            badge.innerText = "SAGA COMPENSATED (ROLLED BACK)";
            badge.className = "text-[11px] font-mono px-2.5 py-1 rounded-md bg-red-500/20 text-red-300 border border-red-500/40 font-semibold";
        }

        // Refresh inventory, orders, and events
        await Promise.all([fetchInventory(), fetchOrders(), fetchEvents()]);
    } catch (err) {
        trace.innerHTML += `<div class="text-red-400 font-bold">Network Exception: ${err.message}</div>`;
        badge.innerText = "NETWORK ERROR";
        badge.className = "text-[11px] font-mono px-2.5 py-1 rounded-md bg-red-500/20 text-red-300 border border-red-500/40 font-semibold";
    } finally {
        btn.disabled = false;
    }
});

// Real-time simulated throughput jitter
setInterval(() => {
    const el = document.getElementById('liveThroughputCounter');
    if (el) {
        const val = 1800 + Math.floor(Math.random() * 120);
        el.innerText = `${val.toLocaleString()} msg/s`;
    }
}, 3000);

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    fetchInventory();
    fetchOrders();
    fetchEvents();
});
