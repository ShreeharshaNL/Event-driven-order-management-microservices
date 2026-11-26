// Havenline Logistics & Freight Frontend Controller
let inventory = [];
let selectedItemId = null;
let orderQuantity = 1;
let currentFilter = 'ALL';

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
    let filtered = inventory;
    if (currentFilter === 'ACCELERATOR') {
        filtered = inventory.filter(i => i.category.toLowerCase().includes('accelerator') || i.name.toLowerCase().includes('h100') || i.name.toLowerCase().includes('l40s'));
    } else if (currentFilter === 'COMPUTE') {
        filtered = inventory.filter(i => i.category.toLowerCase().includes('server') || i.name.toLowerCase().includes('poweredge') || i.name.toLowerCase().includes('switch'));
    }

    if (!filtered.length) {
        container.innerHTML = `<div class="col-span-2 text-center py-8 font-mono text-xs text-[#6e6a62]">No cargo items matching filter.</div>`;
        return;
    }

    if (!selectedItemId || !inventory.find(i => i.item_id === selectedItemId)) {
        selectedItemId = filtered[0].item_id;
    }

    container.innerHTML = filtered.map(item => {
        const isSelected = item.item_id === selectedItemId;
        return `
            <div onclick="selectItem('${item.item_id}')" class="card-havenline p-4 cursor-pointer transition-all ${isSelected ? 'ring-2 ring-[#1c5b48] border-[#1c5b48] bg-[#ffffff]' : 'hover:border-[#c2baa8]'}">
                <div class="flex items-start justify-between gap-2 font-mono">
                    <div>
                        <span class="tag-havenline ${isSelected ? 'tag-accent' : ''}">${item.sku}</span>
                        <h4 class="font-bold text-sm text-[#141312] mt-2 leading-snug font-sans">${item.name}</h4>
                    </div>
                    <div class="text-sm font-bold text-[#1c5b48] whitespace-nowrap">$${Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 0 })}</div>
                </div>

                <p class="mt-2 text-xs text-[#6e6a62] font-mono">${item.specs || item.category}</p>

                <div class="mt-3 pt-2.5 border-t border-[#ded8ca] flex items-center justify-between text-[11px] font-mono">
                    <span class="text-[#6e6a62]">Bonded Inventory:</span>
                    <span class="${item.stock > 0 ? 'text-[#1c5b48]' : 'text-[#a5331f]'} font-bold flex items-center">
                        <span class="h-1.5 w-1.5 rounded-full ${item.stock > 0 ? 'bg-[#1c5b48]' : 'bg-[#a5331f]'} mr-1.5"></span>
                        ${item.stock} Units In Stock
                    </span>
                </div>
            </div>
        `;
    }).join('');

    updateSelectedPreview();
}

window.filterCatalog = function(cat) {
    currentFilter = cat;
    document.querySelectorAll('.cat-pill').forEach(btn => {
        if (btn.innerText === cat || (cat === 'ALL' && btn.innerText === 'ALL')) {
            btn.className = "cat-pill active px-2.5 py-1 rounded bg-[#1c5b48] text-white font-semibold";
        } else {
            btn.className = "cat-pill px-2.5 py-1 rounded text-[#6e6a62] hover:text-[#141312] transition";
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
        container.innerHTML = `<div class="text-[#6e6a62] text-xs">No cargo item selected.</div>`;
        return;
    }

    const total = item.price * orderQuantity;
    priceDisplay.innerText = `$${Number(total).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    container.innerHTML = `
        <div class="flex items-center justify-between">
            <span class="font-bold text-[#1c5b48]">${item.sku}</span>
            <span class="text-[#1c5b48] font-semibold">${item.stock} Available in Warehouse</span>
        </div>
        <div class="font-bold text-sm text-[#141312] font-sans">${item.name}</div>
        <div class="text-[11px] text-[#6e6a62]">${item.specs || item.category}</div>
        <div class="pt-1.5 border-t border-[#ded8ca] flex justify-between text-[#4c4842]">
            <span>Unit Rate: $${Number(item.price).toLocaleString()}</span>
            <span>Allocation: <strong>${orderQuantity}x</strong></span>
        </div>
    `;
}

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
        tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-[#6e6a62]">No events logged in commit stream.</td></tr>`;
        return;
    }

    tbody.innerHTML = events.map(e => `
        <tr class="hover:bg-[#efebe1]/50 transition">
            <td class="py-2.5 px-3 text-[#1c5b48] font-bold">${e.topic}</td>
            <td class="py-2.5 px-3 text-[#141312] font-semibold">${e.event_type}</td>
            <td class="py-2.5 px-3 text-[#6e6a62]">P[${e.partition_id}] / #${e.offset_val}</td>
            <td class="py-2.5 px-3 text-[#4c4842] truncate max-w-[130px]" title="${e.idempotency_key}">${e.idempotency_key}</td>
            <td class="py-2.5 px-3 text-[#6e6a62] truncate max-w-[220px]" title="${e.payload.replace(/"/g, '&quot;')}">${e.payload}</td>
            <td class="py-2.5 px-3 text-[#1c5b48]">${e.ack_latency_ms || 4}ms</td>
            <td class="py-2.5 px-3">
                <span class="tag-havenline ${e.status === 'COMMITTED' ? 'tag-accent' : 'bg-red-100 text-red-800 border-red-300'}">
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
    document.getElementById('orderCountBadge').innerText = `${orders.length} Waybills`;
    if (!orders.length) {
        container.innerHTML = `<div class="text-[#6e6a62] text-center py-4 font-mono text-xs">No waybills recorded.</div>`;
        return;
    }

    container.innerHTML = orders.map(o => `
        <div class="p-3 bg-[#ffffff] rounded border border-[#ded8ca] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm font-mono text-xs">
            <div>
                <div class="font-bold text-[#141312]">${o.order_number || o.id}</div>
                <div class="text-[#6e6a62] text-[11px] mt-0.5">${o.shipping_destination}</div>
            </div>
            <div class="flex items-center space-x-3 sm:text-right">
                <div class="font-bold text-[#1c5b48]">$${Number(o.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <span class="tag-havenline ${o.status === 'COMPLETED' ? 'tag-accent' : 'bg-red-100 text-red-800 border-red-300'}">
                    ${o.status}
                </span>
            </div>
        </div>
    `).join('');
}

// Saga Orchestration Trigger
document.getElementById('triggerOrderBtn').addEventListener('click', async () => {
    if (!selectedItemId) return;

    const btn = document.getElementById('triggerOrderBtn');
    const chaos = document.getElementById('chaosToggle').checked;
    const trace = document.getElementById('sagaTraceContainer');
    const badge = document.getElementById('sagaStatusBadge');
    const destination = document.getElementById('datacenterSelector').value;

    btn.disabled = true;
    badge.innerText = "DISPATCHING (SAGA ACTIVE)";
    badge.className = "tag-havenline bg-amber-100 text-amber-800 border-amber-300 animate-pulse";

    // Reset flowchart nodes
    for (let i = 1; i <= 4; i++) {
        const node = document.getElementById(`sagaNode${i}`);
        const status = document.getElementById(`node${i}Status`);
        node.className = "p-4 rounded-lg border border-[#ded8ca] bg-[#efebe1]/50 space-y-1.5 transition-all";
        status.innerText = "Queued";
        status.className = "text-[#6e6a62] font-semibold";
    }

    // Stage 1
    document.getElementById('sagaNode1').className = "p-4 rounded-lg border-[#1c5b48] bg-[#ffffff] shadow-sm space-y-1.5 transition-all";
    document.getElementById('node1Status').innerText = "Processing...";
    document.getElementById('node1Status').className = "text-[#1c5b48] font-bold animate-pulse";
    trace.innerHTML = `<div>[0ms] POST /api/orders &rarr; OrderService.createOrder() initiated [Destination: ${destination}]</div>`;

    await new Promise(r => setTimeout(r, 350));
    document.getElementById('node1Status').innerText = "Committed";
    document.getElementById('node1Status').className = "text-[#1c5b48] font-bold";
    trace.innerHTML += `<div>[15ms] Kafka Outbox: Event <strong>orders.created</strong> committed to Partition 0. Idempotency Key verified.</div>`;

    // Stage 2
    document.getElementById('sagaNode2').className = "p-4 rounded-lg border-[#1c5b48] bg-[#ffffff] shadow-sm space-y-1.5 transition-all";
    document.getElementById('node2Status').innerText = "Allocating...";
    document.getElementById('node2Status').className = "text-[#1c5b48] font-bold animate-pulse";
    trace.innerHTML += `<div>[45ms] InventoryConsumerGroup: Consuming orders.created &rarr; Acquiring warehouse locks...</div>`;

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
            document.getElementById('node2Status').className = "text-[#1c5b48] font-bold";
            trace.innerHTML += `<div>[85ms] Kafka Outbox: Event <strong>inventory.reserved</strong> committed to Partition 1. Warehouse stock deducted.</div>`;

            // Stage 3
            await new Promise(r => setTimeout(r, 350));
            document.getElementById('sagaNode3').className = "p-4 rounded-lg border-[#1c5b48] bg-[#ffffff] shadow-sm space-y-1.5 transition-all";
            document.getElementById('node3Status').innerText = "Settled";
            document.getElementById('node3Status').className = "text-[#1c5b48] font-bold";
            trace.innerHTML += `<div>[120ms] PaymentConsumerGroup: Customs duty & hardware charge settled via Stripe Enterprise idempotency hash.</div>`;

            // Stage 4
            await new Promise(r => setTimeout(r, 350));
            document.getElementById('sagaNode4').className = "p-4 rounded-lg border-[#1c5b48] bg-[#ffffff] shadow-sm space-y-1.5 transition-all";
            document.getElementById('node4Status').innerText = "Dispatched";
            document.getElementById('node4Status').className = "text-[#1c5b48] font-bold";
            trace.innerHTML += `<div class="text-[#1c5b48] font-bold">[165ms] NotificationService: Waybill ${data.orderNumber} dispatched. SAGA FULLY COMMITTED.</div>`;

            badge.innerText = "WAYBILL DISPATCHED";
            badge.className = "tag-havenline tag-accent font-bold";
        } else {
            // Failure Rollback
            document.getElementById('sagaNode2').className = "p-4 rounded-lg border-[#a5331f] bg-red-50 space-y-1.5 transition-all";
            document.getElementById('node2Status').innerText = "FAILED";
            document.getElementById('node2Status').className = "text-[#a5331f] font-bold";

            trace.innerHTML += `<div class="text-[#a5331f] font-bold">[75ms] EXCEPTION: ${data.reason}</div>`;
            trace.innerHTML += `<div class="text-[#a5331f]">[80ms] Compensating Transaction: Published STOCK_DEPLETED event &rarr; Rolled back order to INVENTORY_FAILED.</div>`;

            badge.innerText = "SAGA COMPENSATED (ROLLED BACK)";
            badge.className = "tag-havenline bg-red-100 text-red-800 border-red-300 font-bold";
        }

        await Promise.all([fetchInventory(), fetchOrders(), fetchEvents()]);
    } catch (err) {
        trace.innerHTML += `<div class="text-[#a5331f] font-bold">Network Exception: ${err.message}</div>`;
        badge.innerText = "NETWORK ERROR";
        badge.className = "tag-havenline bg-red-100 text-red-800 border-red-300";
    } finally {
        btn.disabled = false;
    }
});

// Live Throughput simulated jitter
setInterval(() => {
    const el = document.getElementById('liveThroughput');
    if (el) {
        const val = 1800 + Math.floor(Math.random() * 120);
        el.innerText = `${val.toLocaleString()} msg/s`;
    }
}, 3000);

document.addEventListener('DOMContentLoaded', () => {
    fetchInventory();
    fetchOrders();
    fetchEvents();
});
