import assert from 'node:assert/strict';
import test from 'node:test';
import { canTransitionOrderStatus, hashPassword, signJwt, verifyJwt, verifyPassword } from '../worker/security.js';
import { createEnvelope } from '../worker/saga.js';

test('OrderStatus finite state machine rejects invalid transitions', () => {
    assert.equal(canTransitionOrderStatus('CREATED', 'INVENTORY_RESERVED'), true);
    assert.equal(canTransitionOrderStatus('INVENTORY_RESERVED', 'PAYMENT_FAILED'), true);
    assert.equal(canTransitionOrderStatus('PAYMENT_FAILED', 'CANCELLED'), true);
    assert.equal(canTransitionOrderStatus('COMPLETED', 'CREATED'), false);
    assert.equal(canTransitionOrderStatus('INVENTORY_FAILED', 'PAYMENT_COMPLETED'), false);
});

test('WebCrypto PBKDF2 password hashing and HS256 JWT roundtrip', async () => {
    const hash = await hashPassword('NexusDistributed!2026');
    assert.equal(await verifyPassword('NexusDistributed!2026', hash), true);
    assert.equal(await verifyPassword('wrong-pass', hash), false);

    const env = { JWT_SECRET: 'test-nexus-signing-secret-32-chars-minimum' };
    const token = await signJwt({ sub: 'usr-123', email: 'u@example.com', name: 'Sam', role: 'ROLE_USER' }, env);
    const claims = await verifyJwt(token, env);
    assert.equal(claims.sub, 'usr-123');
    assert.equal(await verifyJwt(token + 'x', env), null);
});

test('EventEnvelope version 2.0 includes schemaVersion, eventId, correlationId, and idempotencyKey', () => {
    const evt = createEnvelope({
        eventType: 'OrderCreated',
        aggregateId: 'ord-99',
        correlationId: 'corr-abc',
        idempotencyKey: 'idem-xyz',
        sourceService: 'api-gateway-edge',
        failureMode: 'payment_fail',
        payload: { itemId: 'inv-laptop', quantity: 2 },
    });
    assert.equal(evt.schemaVersion, '2.0');
    assert.ok(evt.eventId.startsWith('evt-'));
    assert.equal(evt.correlationId, 'corr-abc');
    assert.equal(evt.idempotencyKey, 'idem-xyz');
    assert.equal(evt.failureMode, 'PAYMENT_FAIL');
});
