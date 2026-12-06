const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
function priceInRupees(dollars) { return rupees.format(Number(dollars || 0) * 85); }

function escapeText(value) {
    const span = document.createElement('span');
    span.textContent = value ?? '';
    return span.innerHTML.replaceAll('"', '&quot;');
}

function generateIdemKey() {
    return 'idem-' + (crypto.randomUUID ? crypto.randomUUID().slice(0, 14) : Date.now().toString(36));
}

let authToken = localStorage.getItem('nexus_jwt') || null;
let currentUser = null;
let inventory = [];
let recentOrders = [];
let placingOrder = false;
let selectedItemId = null;
let orderQuantity = 1;
let isRegisterMode = false;

function authHeaders(extra = {}) {
    return authToken ? { ...extra, Authorization: `Bearer ${authToken}` } : extra;
}

function renderAuthStatus() {
    const badge = document.getElementById('authStatusBadge');
    const logoutBtn = document.getElementById('logoutBtn');
    const openBtn = document.getElementById('openAuthModalBtn');
    if (currentUser) {
        badge.textContent = `${currentUser.email} (${currentUser.role})`;
        badge.className = 'px-2.5 py-1 rounded-full bg-[#1c5b48]/10 border border-[#1c5b48] text-[#1c5b48] font-bold';
        logoutBtn.classList.remove('hidden');
        openBtn.textContent = 'Switch User';
    } else {
        badge.textContent = 'Guest (Sign in or Demo to place orders)';
        badge.className = 'px-2.5 py-1 rounded-full bg-[#efebe1] border border-[#ded8ca] text-[#4c4842]';
        logoutBtn.classList.add('hidden');
        openBtn.textContent = 'Sign In';
    }
}

async function restoreSession() {
    if (!authToken) { renderAuthStatus(); return; }
    try {
        const res = await fetch('/api/auth/me', { headers: authHeaders() });
        if (!res.ok) throw new Error();
        const data = await res.json();
        currentUser = data.user;
    } catch {
        authToken = null;
        currentUser = null;
        localStorage.removeItem('nexus_jwt');
    }
    renderAuthStatus();
}

async function startDemoSession() {
    const res = await fetch('/api/auth/demo', { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.access_token) {
        authToken = data.access_token;
        currentUser = data.user;
        localStorage.setItem('nexus_jwt', authToken);
        renderAuthStatus();
        await Promise.all([fetchOrders(), fetchObservability()]);
    }
}

async function fetchInventory() {
    try {
        const res = await fetch('/api/inventory');
        const data = await res.json();
        if (data.success) {
            inventory = data.items;
            renderInventory();
        }
    } catch (e) {
        console.error('Failed to load inventory:', e);
    }
}

function renderInventory() {
    const container = document.getElementById('catalogList');
    if (!inventory.length) {
        container.innerHTML = `<div class="col-span-full text-center py-8 font-mono text-sm text-[#78746c]">No inventory records found.</div>`;
        return;
    }
    if (!selectedItemId || !inventory.find(i => i.item_id === selectedItemId)) {
        selectedItemId = inventory[0].item_id;
    }
    container.innerHTML = inventory.map(item => {
        const isSelected = item.item_id === selectedItemId;
        return `
            <button type="button" data-item="${escapeText(item.item_id)}" aria-pressed="${isSelected}" class="text-left card-havenline p-5 cursor-pointer transition-all ${isSelected ? 'ring-2 ring-[#1c5b48] border-[#1c5b48] shadow-md' : 'hover:border-[#c2baa8]'}">
                <div class="flex items-start justify-between gap-2 font-mono">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${isSelected ? 'bg-[#1c5b48] text-white' : 'bg-[#efebe1] text-[#1c5b48]'}">${escapeText(item.sku)}</span>
                        <h4 class="font-bold text-base text-[#141312] mt-2.5 leading-snug font-sans">${escapeText(item.name)}</h4>
                    </div>
                    <div class="text-base font-extrabold text-[#1c5b48] whitespace-nowrap font-mono">${priceInRupees(item.price)}</div>
                </div>
                <p class="mt-2 text-xs text-[#78746c] font-mono">${escapeText(item.specs || item.category)}</p>
                <div class="mt-4 pt-3 border-t border-[#ded8ca] flex items-center justify-between text-xs font-mono">
                    <span class="text-[#78746c]">Available / Reserved:</span>
                    <span class="${item.stock > 0 ? 'text-[#1c5b48]' : 'text-red-600'} font-bold">${item.stock} avail / ${item.reserved_stock || 0} rsv</span>
                </div>
            </button>
        `;
    }).join('');
    updateSelectedPreview();
}

document.getElementById('catalogList').addEventListener('click', event => {
    const card = event.target.closest('[data-item]');
    if (!card) return;
    selectedItemId = card.dataset.item;
    orderQuantity = 1;
    renderInventory();
});

window.adjustQuantity = function(delta) {
    const item = inventory.find(i => i.item_id === selectedItemId);
    const max = Math.max(1, item ? item.stock : 10);
    orderQuantity = Math.max(1, Math.min(max, orderQuantity + delta));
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
    orderQuantity = Math.max(1, Math.min(orderQuantity, Math.max(1, item.stock)));
    document.getElementById('orderQuantityDisplay').textContent = orderQuantity;
    document.getElementById('triggerOrderBtn').disabled = placingOrder || item.stock < 1;
    priceDisplay.innerText = priceInRupees(item.price * orderQuantity);
    container.innerHTML = `
        <div class="flex items-center justify-between font-mono text-xs">
            <span class="font-bold text-[#1c5b48]">${escapeText(item.sku)}</span>
            <span class="text-[#1c5b48] font-semibold">${item.stock} Available</span>
        </div>
        <div class="font-bold text-base text-[#141312] font-sans">${escapeText(item.name)}</div>
        <div class="pt-2 border-t border-[#ded8ca] flex justify-between text-xs text-[#4c4842] font-mono">
            <span>Unit Rate: ${priceInRupees(item.price)}</span>
            <span>Qty: <strong>${orderQuantity}x</strong></span>
        </div>
    `;
}

async function fetchOrders() {
    try {
        const res = await fetch('/api/orders', { headers: authHeaders() });
        const data = await res.json();
        if (data.success) {
            recentOrders = data.orders || [];
            renderOrders();
        }
    } catch (e) { console.error('Failed to load orders:', e); }
}

document.getElementById('listQuery').addEventListener('input', renderOrders);

function statusPillClass(status) {
    if (status === 'COMPLETED') return 'bg-[#efebe1] text-[#1c5b48] border-[#ded8ca]';
    if (status === 'CREATED' || status === 'INVENTORY_RESERVED' || status === 'PAYMENT_COMPLETED') return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-red-50 text-red-700 border-red-200';
}

function renderOrders() {
    const query = document.getElementById('listQuery').value.trim().toLowerCase();
    const orders = recentOrders.filter(o =>
        [o.order_number, o.id, o.shipping_destination, o.status, o.correlation_id, o.compensation_status]
            .some(v => String(v ?? '').toLowerCase().includes(query)));
    document.getElementById('matchCount').textContent = query ? `${orders.length} matching orders` : '';
    document.getElementById('orderCountBadge').innerText = `${recentOrders.length} recent orders`;
    const container = document.getElementById('ordersList');
    if (!orders.length) {
        container.innerHTML = `<div class="text-[#78746c] text-center py-6 font-mono text-xs">No matching orders.</div>`;
        return;
    }
    container.innerHTML = orders.map(o => `
        <div class="p-4 bg-white rounded-xl border border-[#ded8ca] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm font-mono text-xs">
            <div class="space-y-1">
                <div class="flex items-center gap-2">
                    <span class="font-bold text-[#141312] text-sm">${escapeText(o.order_number || o.id)}</span>
                    ${o.compensation_status === 'COMPENSATED' ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px]">COMPENSATED</span>' : ''}
                    ${o.payment_gateway ? `<span class="px-2 py-0.5 rounded-full bg-[#efebe1] text-[#4c4842] text-[10px]">${escapeText(o.payment_gateway)}</span>` : ''}
                </div>
                <div class="text-[#78746c] text-xs">${escapeText(o.shipping_destination)} &bull; corr: ${escapeText((o.correlation_id || '').slice(0, 16))}</div>
                <button class="record-link underline text-[#1c5b48]" type="button" data-record="${escapeText(o.id)}" data-name="${escapeText(o.order_number || o.id)}">View timeline</button>
            </div>
            <div class="flex items-center space-x-4 sm:text-right">
                <div class="font-extrabold text-base text-[#1c5b48]">${priceInRupees(o.total_amount)}</div>
                <span class="px-3 py-1 rounded-full border text-xs font-bold ${statusPillClass(o.status)}">${escapeText(o.status)}</span>
            </div>
        </div>
    `).join('');
}

async function fetchObservability() {
    try {
        const [obsRes, dlqRes] = await Promise.all([
            fetch('/api/observability', { headers: authHeaders() }),
            fetch('/api/dlq', { headers: authHeaders() }),
        ]);
        const obs = await obsRes.json();
        const dlq = await dlqRes.json();
        if (obs.success) renderObservability(obs);
        if (dlq.success) renderDlq(dlq.events || []);
    } catch (e) { console.error('Observability load failed:', e); }
}

function renderObservability(obs) {
    const grid = document.getElementById('obsMetricsGrid');
    const st = obs.ordersByStatus || {};
    const lat = obs.measuredStageLatencyMs || {};
    const cards = [
        { k: 'Completed Orders', v: st.COMPLETED || 0 },
        { k: 'Compensations', v: obs.compensationsExecuted || 0 },
        { k: 'Dedup Skipped', v: obs.duplicatesSkipped || 0 },
        { k: 'Outbox Pending / Pub', v: `${obs.outbox?.PENDING || 0} / ${obs.outbox?.PUBLISHED || 0}` },
        { k: 'DLQ Depth', v: obs.dlqDepth || 0 },
        { k: 'Stage p50 / p95 ms', v: `${lat.p50 || 0} / ${lat.p95 || 0} ms` },
    ];
    grid.innerHTML = cards.map(c => `
        <div class="p-3.5 rounded-xl bg-[#efebe1] border border-[#ded8ca]">
            <div class="text-[10px] text-[#78746c] uppercase">${escapeText(c.k)}</div>
            <div class="text-base font-extrabold text-[#141312] mt-1">${escapeText(String(c.v))}</div>
        </div>
    `).join('');

    const tracesEl = document.getElementById('recentTracesList');
    const traces = obs.recentTraces || [];
    tracesEl.innerHTML = traces.length ? traces.map(t => `
        <div class="p-2.5 rounded-lg bg-[#f6f3ec] border border-[#ded8ca] flex items-center justify-between gap-2">
            <div>
                <span class="font-bold text-[#1c5b48]">${escapeText(t.step)}</span>
                <span class="text-[#78746c]">(${escapeText(t.service_name)})</span>
                <div class="text-[10px] text-[#4c4842]">${escapeText(t.detail)}</div>
            </div>
            <div class="text-right shrink-0">
                <div class="font-bold">${t.duration_ms}ms</div>
                <div class="text-[10px] text-[#78746c]">try #${t.attempt || 1}</div>
            </div>
        </div>
    `).join('') : '<div class="text-[#78746c]">No traces recorded yet.</div>';
}

function renderDlq(events) {
    const dlqEl = document.getElementById('dlqList');
    dlqEl.innerHTML = events.length ? events.map(e => `
        <div class="p-3 rounded-lg bg-white border border-[#ded8ca] flex items-center justify-between gap-2">
            <div>
                <div class="font-bold text-[#141312]">${escapeText(e.aggregate_id)} &bull; <span class="${e.status === 'DEAD_LETTERED' ? 'text-red-600' : 'text-[#1c5b48]'}">${escapeText(e.status)}</span></div>
                <div class="text-[10px] text-[#78746c]">${escapeText(e.source_queue)} · ${escapeText(e.error_message)}</div>
            </div>
            ${e.status === 'DEAD_LETTERED' ? `<button type="button" data-replay-dlq="${escapeText(e.id)}" class="px-2.5 py-1 rounded-full bg-[#1c5b48] text-white text-[11px] font-bold cursor-pointer">Replay</button>` : ''}
        </div>
    `).join('') : '<div class="text-[#78746c]">Dead-letter queue is empty.</div>';
}

document.getElementById('dlqList').addEventListener('click', async event => {
    const btn = event.target.closest('[data-replay-dlq]');
    if (!btn) return;
    if (!authToken) await startDemoSession();
    const res = await fetch(`/api/dlq/${encodeURIComponent(btn.dataset.replayDlq)}/replay`, { method: 'POST', headers: authHeaders() });
    if (res.ok) {
        setTimeout(() => { fetchOrders(); fetchInventory(); fetchObservability(); }, 1200);
    }
});

function paintStageNodes(order, traces) {
    const status = order?.status || 'CREATED';
    const reset = (i, label, cls = 'border-[#ded8ca] bg-[#efebe1]/40', textCls = 'text-[#78746c]') => {
        document.getElementById(`sagaNode${i}`).className = `p-5 rounded-xl border ${cls} space-y-2 transition-all`;
        const el = document.getElementById(`node${i}Status`);
        el.textContent = label;
        el.className = `pt-2 border-t border-[#ded8ca] text-xs font-mono ${textCls}`;
    };
    const okCls = 'border-[#1c5b48] bg-white shadow-md';
    const okTxt = 'text-[#1c5b48] font-bold';
    const failCls = 'border-red-400 bg-red-50';
    const failTxt = 'text-red-700 font-bold';

    reset(1, 'Outbox Committed', okCls, okTxt);
    if (status === 'CREATED') {
        reset(2, 'Queued / Waiting…');
        reset(3, 'Waiting');
        reset(4, 'Waiting');
    } else if (status === 'INVENTORY_FAILED') {
        reset(2, 'FAILED / Rolled back', failCls, failTxt);
        reset(3, 'Skipped');
        reset(4, 'Terminated');
    } else if (status === 'INVENTORY_RESERVED') {
        reset(2, 'Reserved Atomically', okCls, okTxt);
        reset(3, 'Authorizing Mock…');
        reset(4, 'Waiting');
    } else if (status === 'PAYMENT_FAILED' || status === 'CANCELLED') {
        reset(2, 'Reserved -> Released', okCls, okTxt);
        reset(3, 'Declined (MOCK)', failCls, failTxt);
        reset(4, order.compensation_status === 'COMPENSATED' ? 'COMPENSATED' : 'Compensating…', failCls, failTxt);
    } else if (status === 'PAYMENT_COMPLETED' || status === 'COMPLETED') {
        reset(2, 'Reserved Atomically', okCls, okTxt);
        reset(3, 'Settled (MOCK)', okCls, okTxt);
        reset(4, status === 'COMPLETED' ? 'Dispatched (Sim)' : 'Finalizing…', okCls, okTxt);
    }

    const traceEl = document.getElementById('sagaTraceContainer');
    traceEl.innerHTML = (traces || []).map(t =>
        `<div>[${escapeText(t.service_name)}] <strong>${escapeText(t.step)}</strong> (${t.duration_ms}ms) &mdash; ${escapeText(t.detail)}</div>`
    ).join('');
}

document.getElementById('triggerOrderBtn').addEventListener('click', async () => {
    if (placingOrder) return;
    if (!authToken) await startDemoSession();

    const itemId = selectedItemId;
    const quantity = orderQuantity;
    const destination = document.getElementById('datacenterSelector').value;
    const failureMode = document.getElementById('failureModeSelect').value;
    const idempotencyKey = document.getElementById('idempotencyKeyInput').value.trim();
    const badge = document.getElementById('sagaStatusBadge');

    placingOrder = true;
    document.getElementById('triggerOrderBtn').disabled = true;
    badge.textContent = 'DISPATCHING TO QUEUE…';
    badge.className = 'px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-amber-100 text-amber-800 border border-amber-300';

    try {
        const res = await fetch('/api/orders', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey }),
            body: JSON.stringify({ itemId, quantity, destination, failureMode, idempotencyKey }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Order submission failed');

        if (data.idempotentReplay) {
            badge.textContent = 'IDEMPOTENT REPLAY (200 OK)';
            badge.className = 'px-3.5 py-1.5 rounded-full text-xs font-mono font-bold bg-[#efebe1] text-[#1c5b48] border border-[#1c5b48]';
        }

        const orderId = data.orderId || data.order?.id;
        for (let i = 0; i < 16; i++) {
            const detailRes = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { headers: authHeaders() });
            const detail = await detailRes.json();
            if (detail.order) {
                paintStageNodes(detail.order, detail.traces);
                if (['COMPLETED', 'INVENTORY_FAILED', 'CANCELLED'].includes(detail.order.status)) {
                    badge.textContent = detail.order.compensation_status === 'COMPENSATED'
                        ? 'COMPENSATED -> CANCELLED'
                        : detail.order.status;
                    break;
                }
                if (failureMode === 'OUTBOX_CRASH' || (failureMode === 'POISON_DLQ' && i >= 6)) {
                    badge.textContent = failureMode === 'OUTBOX_CRASH' ? 'OUTBOX HELD (PENDING)' : 'RETRYING / DEAD-LETTERED';
                    break;
                }
            }
            await new Promise(r => setTimeout(r, 550));
        }
        if (!document.getElementById('keepIdemKeyToggle').checked) {
            document.getElementById('idempotencyKeyInput').value = generateIdemKey();
        }
        await Promise.all([fetchInventory(), fetchOrders(), fetchObservability()]);
    } catch (err) {
        badge.textContent = 'ERROR';
        document.getElementById('sagaTraceContainer').innerHTML = `<div class="text-red-700 font-bold">${escapeText(err.message)}</div>`;
    } finally {
        placingOrder = false;
        updateSelectedPreview();
    }
});

// UI controls wiring
document.getElementById('refreshIdemKeyBtn').onclick = () => {
    document.getElementById('idempotencyKeyInput').value = generateIdemKey();
};
document.getElementById('demoLoginBtn').onclick = startDemoSession;
document.getElementById('logoutBtn').onclick = () => {
    authToken = null;
    currentUser = null;
    localStorage.removeItem('nexus_jwt');
    renderAuthStatus();
    fetchOrders();
};
document.getElementById('refreshObsBtn').onclick = fetchObservability;
document.getElementById('relayOutboxBtn').onclick = async () => {
    if (!authToken) await startDemoSession();
    const res = await fetch('/api/outbox/relay', { method: 'POST', headers: authHeaders() });
    if (res.ok) {
        setTimeout(() => { fetchOrders(); fetchInventory(); fetchObservability(); }, 1000);
    }
};

const authModal = document.getElementById('authModal');
document.getElementById('openAuthModalBtn').onclick = () => authModal.showModal();
document.getElementById('closeAuthModalBtn').onclick = () => authModal.close();
document.getElementById('toggleAuthModeBtn').onclick = () => {
    isRegisterMode = !isRegisterMode;
    document.getElementById('authNameWrap').classList.toggle('hidden', !isRegisterMode);
    document.getElementById('toggleAuthModeBtn').textContent = isRegisterMode ? 'Already registered? Sign In' : 'Need an account? Register';
};
document.getElementById('authForm').addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('authErrorMsg');
    errEl.classList.add('hidden');
    const endpoint = isRegisterMode ? '/api/auth/register' : '/api/auth/login';
    const payload = {
        email: document.getElementById('authEmailInput').value.trim(),
        password: document.getElementById('authPasswordInput').value,
    };
    if (isRegisterMode) payload.name = document.getElementById('authNameInput').value.trim();
    const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) {
        errEl.textContent = data.error || 'Authentication failed';
        errEl.classList.remove('hidden');
        return;
    }
    authToken = data.access_token;
    currentUser = data.user;
    localStorage.setItem('nexus_jwt', authToken);
    renderAuthStatus();
    authModal.close();
    await Promise.all([fetchOrders(), fetchObservability()]);
});

document.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('idempotencyKeyInput').value = generateIdemKey();
    await restoreSession();
    await Promise.all([fetchInventory(), fetchOrders(), fetchObservability()]);
});
