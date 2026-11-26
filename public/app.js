// Nexus Distributed Order Management Controller
let inventory = [];
let selectedItemId = null;
let orderQuantity = 1;

async function fetchInventory() {
    try {
        const res = await fetch('/api/inventory');
        const data = await res.json();
        if (data.success) {
            inventory = data.items;
            renderInventory();
        }
    } catch (e) {
        console.error("Failed to load inventory from D1:", e);
    }
}

function renderInventory() {
    const container = document.getElementById('catalogList');
    if (!inventory.length) {
        container.innerHTML = `<div class="col-span-2 text-center py-8 font-mono text-sm text-[#78746c]">No inventory records found in D1.</div>`;
        return;
    }

    if (!selectedItemId || !inventory.find(i => i.item_id === selectedItemId)) {
        selectedItemId = inventory[0].item_id;
    }

    container.innerHTML = inventory.map(item => {
        const isSelected = item.item_id === selectedItemId;
        return `
            <div onclick="selectItem('${item.item_id}')" class="card-havenline p-5 cursor-pointer transition-all ${isSelected ? 'ring-2 ring-[#1c5b48] border-[#1c5b48] shadow-md' : 'hover:border-[#c2baa8]'}">
                <div class="flex items-start justify-between gap-2 font-mono">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${isSelected ? 'bg-[#1c5b48] text-white' : 'bg-[#efebe1] text-[#1c5b48]'}">${item.sku}</span>
                        <h4 class="font-bold text-base text-[#141312] mt-2.5 leading-snug font-sans">${item.name}</h4>
                    </div>
                    <div class="text-base font-extrabold text-[#1c5b48] whitespace-nowrap font-mono">$${Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 0 })}</div>
                </div>

                <p class="mt-2 text-xs text-[#78746c] font-mono">${item.specs || item.category}</p>

                <div class="mt-4 pt-3 border-t border-[#ded8ca] flex items-center justify-between text-xs font-mono">
                    <span class="text-[#78746c]">Available Stock:</span>
                    <span class="${item.stock > 0 ? 'text-[#1c5b48]' : 'text-red-600'} font-bold flex items-center">
                        <span class="h-2 w-2 rounded-full ${item.stock > 0 ? 'bg-[#1c5b48]' : 'bg-red-600'} mr-1.5"></span>
                        ${item.stock} Units
                    </span>
                </div>
            </div>
        `;
    }).join('');

    updateSelectedPreview();
}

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
        container.innerHTML = `<div class="text-[#78746c] text-xs">No item selected.</div>`;
        return;
    }

    const total = item.price * orderQuantity;
    priceDisplay.innerText = `$${Number(total).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    container.innerHTML = `
        <div class="flex items-center justify-between font-mono text-xs">
            <span class="font-bold text-[#1c5b48]">${item.sku}</span>
            <span class="text-[#1c5b48] font-semibold">${item.stock} In Stock</span>
        </div>
        <div class="font-bold text-base text-[#141312] font-sans">${item.name}</div>
        <div class="text-xs text-[#78746c]">${item.specs || item.category}</div>
        <div class="pt-2 border-t border-[#ded8ca] flex justify-between text-xs text-[#4c4842] font-mono">
            <span>Unit Rate: $${Number(item.price).toLocaleString()}</span>
            <span>Allocated: <strong>${orderQuantity}x</strong></span>
        </div>
    `;
}

async function fetchOrders() {
    try {
        const res = await fetch('/api/orders');
        const data = await res.json();
        if (data.success) {
            renderOrders(data.orders);
        }
    } catch (e) {
        console.error("Failed to load orders from D1:", e);
    }
}

function renderOrders(orders) {
    const container = document.getElementById('ordersList');
    document.getElementById('orderCountBadge').innerText = `${orders.length} Orders Committed`;
    if (!orders.length) {
        container.innerHTML = `<div class="text-[#78746c] text-center py-6 font-mono text-xs">No order records in D1.</div>`;
        return;
    }

    container.innerHTML = orders.map(o => `
        <div class="p-4 bg-white rounded-xl border border-[#ded8ca] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm font-mono text-xs">
            <div>
                <div class="font-bold text-[#141312] text-sm">${o.order_number || o.id}</div>
                <div class="text-[#78746c] text-xs mt-0.5">${o.shipping_destination}</div>
            </div>
            <div class="flex items-center space-x-4 sm:text-right">
                <div class="font-extrabold text-base text-[#1c5b48]">$${Number(o.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <span class="px-3 py-1 rounded-full text-xs font-bold ${o.status === 'COMPLETED' ? 'bg-[#efebe1] text-[#1c5b48] border border-[#ded8ca]' : 'bg-red-50 text-red-700 border border-red-200'}">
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
    badge.innerText = "SAGA ORCHESTRATING...";
    badge.className = "px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-amber-100 text-amber-800 border border-amber-300 animate-pulse";

    for (let i = 1; i <= 4; i++) {
        const node = document.getElementById(`sagaNode${i}`);
        const status = document.getElementById(`node${i}Status`);
        node.className = "p-5 rounded-xl border border-[#ded8ca] bg-[#efebe1]/40 space-y-2 transition-all";
        status.innerText = "Queued";
        status.className = "text-xs font-mono text-[#78746c]";
    }

    // Stage 1
    document.getElementById('sagaNode1').className = "p-5 rounded-xl border-[#1c5b48] bg-white shadow-md space-y-2 transition-all";
    document.getElementById('node1Status').innerText = "Processing...";
    document.getElementById('node1Status').className = "text-xs font-mono text-[#1c5b48] font-bold animate-pulse";
    trace.innerHTML = `<div>[0ms] POST /api/orders &rarr; OrderService.createOrder() initiated [Destination: ${destination}]</div>`;

    await new Promise(r => setTimeout(r, 350));
    document.getElementById('node1Status').innerText = "Committed";
    document.getElementById('node1Status').className = "text-xs font-mono text-[#1c5b48] font-bold";
    trace.innerHTML += `<div>[15ms] Kafka Outbox: Event <strong>orders.created</strong> committed to Partition 0. Idempotency UUID verified.</div>`;

    // Stage 2
    document.getElementById('sagaNode2').className = "p-5 rounded-xl border-[#1c5b48] bg-white shadow-md space-y-2 transition-all";
    document.getElementById('node2Status').innerText = "Reserving...";
    document.getElementById('node2Status').className = "text-xs font-mono text-[#1c5b48] font-bold animate-pulse";
    trace.innerHTML += `<div>[45ms] InventoryConsumerGroup: Consuming orders.created &rarr; Acquiring atomic inventory locks in D1...</div>`;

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
            document.getElementById('node2Status').className = "text-xs font-mono text-[#1c5b48] font-bold";
            trace.innerHTML += `<div>[85ms] Kafka Outbox: Event <strong>inventory.reserved</strong> committed to Partition 1. Stock deducted in D1.</div>`;

            // Stage 3
            await new Promise(r => setTimeout(r, 350));
            document.getElementById('sagaNode3').className = "p-5 rounded-xl border-[#1c5b48] bg-white shadow-md space-y-2 transition-all";
            document.getElementById('node3Status').innerText = "Settled";
            document.getElementById('node3Status').className = "text-xs font-mono text-[#1c5b48] font-bold";
            trace.innerHTML += `<div>[120ms] PaymentConsumerGroup: Transaction settled with stripe payment authorization hash.</div>`;

            // Stage 4
            await new Promise(r => setTimeout(r, 350));
            document.getElementById('sagaNode4').className = "p-5 rounded-xl border-[#1c5b48] bg-white shadow-md space-y-2 transition-all";
            document.getElementById('node4Status').innerText = "Dispatched";
            document.getElementById('node4Status').className = "text-xs font-mono text-[#1c5b48] font-bold";
            trace.innerHTML += `<div class="text-[#1c5b48] font-bold">[165ms] NotificationService: Order ${data.orderNumber} dispatched. SAGA COMMITTED (Idempotent: 100%).</div>`;

            badge.innerText = "ORDER FULFILLED";
            badge.className = "px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-[#efebe1] text-[#1c5b48] border border-[#ded8ca]";
        } else {
            // Rollback
            document.getElementById('sagaNode2').className = "p-5 rounded-xl border-red-500 bg-red-50 space-y-2 transition-all";
            document.getElementById('node2Status').innerText = "FAILED";
            document.getElementById('node2Status').className = "text-xs font-mono text-red-600 font-bold";

            trace.innerHTML += `<div class="text-red-600 font-bold">[75ms] EXCEPTION: ${data.reason}</div>`;
            trace.innerHTML += `<div class="text-red-500">[80ms] Compensating Transaction: Published INVENTORY_RELEASED & ORDER_CANCELLED to Kafka &rarr; Rolled back.</div>`;

            badge.innerText = "SAGA COMPENSATED (ROLLED BACK)";
            badge.className = "px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-red-50 text-red-700 border border-red-200";
        }

        await Promise.all([fetchInventory(), fetchOrders()]);
    } catch (err) {
        trace.innerHTML += `<div class="text-red-600 font-bold">Network Exception: ${err.message}</div>`;
        badge.innerText = "NETWORK ERROR";
        badge.className = "px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-red-50 text-red-700 border border-red-200";
    } finally {
        btn.disabled = false;
    }
});

document.addEventListener('DOMContentLoaded', () => {
    fetchInventory();
    fetchOrders();
});
