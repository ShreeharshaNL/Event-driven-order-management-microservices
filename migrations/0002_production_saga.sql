-- Nexus Production Distributed Saga Schema Upgrade
-- Adds JWT auth password hashes, Transactional Outbox, Idempotency Keys,
-- Consumer Deduplication, Correlation Tracing, Compensation & DLQ tables.

ALTER TABLE users ADD COLUMN password_hash TEXT;

ALTER TABLE orders ADD COLUMN correlation_id TEXT;
ALTER TABLE orders ADD COLUMN idempotency_key TEXT;
ALTER TABLE orders ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public_demo';
ALTER TABLE orders ADD COLUMN failure_mode TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE orders ADD COLUMN compensation_status TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE orders ADD COLUMN failure_reason TEXT;

ALTER TABLE payments ADD COLUMN correlation_id TEXT;
ALTER TABLE payments ADD COLUMN failure_reason TEXT;

-- Replace legacy misleading gateway label on seeded showcase rows
UPDATE payments SET payment_gateway = 'MOCK_PAYMENT_GATEWAY' WHERE payment_gateway = 'STRIPE_ENTERPRISE';
UPDATE notifications SET channel = 'MOCK_WEBHOOK_DISPATCH', delivery_status = 'SIMULATED_RECORDED';

CREATE TABLE IF NOT EXISTS idempotency_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    order_id TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS outbox_events (
    id TEXT PRIMARY KEY,
    aggregate_id TEXT NOT NULL,
    queue_name TEXT NOT NULL,
    event_type TEXT NOT NULL,
    correlation_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    retry_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    published_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS processed_events (
    dedup_key TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    aggregate_id TEXT NOT NULL,
    processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS saga_traces (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    correlation_id TEXT NOT NULL,
    step TEXT NOT NULL,
    service_name TEXT NOT NULL,
    status TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    attempt INTEGER NOT NULL DEFAULT 1,
    compensation INTEGER NOT NULL DEFAULT 0,
    detail TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dlq_events (
    id TEXT PRIMARY KEY,
    source_queue TEXT NOT NULL,
    aggregate_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DEAD_LETTERED',
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rate_limits (
    bucket_key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    request_count INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_idemp ON idempotency_keys(user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON outbox_events(status, created_at);
CREATE INDEX IF NOT EXISTS idx_saga_traces_order ON saga_traces(order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_dlq_created ON dlq_events(created_at DESC);

INSERT OR IGNORE INTO users (id, name, email, organization, role)
VALUES ('usr-demo', 'Portfolio Demo Reviewer', 'demo@shreeharsha.online', 'Nexus Portfolio Sandbox', 'ROLE_DEMO');
