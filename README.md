# Nexus — Event-Driven Order Management Microservices

[![Live System](https://img.shields.io/badge/Live%20Console-orders.shreeharsha.online-1c5b48?style=for-the-badge&logo=cloudflare)](https://orders.shreeharsha.online)
[![CI Status](https://img.shields.io/badge/CI-Java%2017%20%2B%20Testcontainers%20%2B%20Node-brightgreen?style=for-the-badge&logo=githubactions)](https://github.com/ShreeharshaNL/Event-driven-order-management-microservices/actions)
[![Saga Architecture](https://img.shields.io/badge/Pattern-Outbox%20%2B%20Choreographed%20Saga-553323?style=for-the-badge)](#1-system-architectures-local-kafka-vs-cloudflare-queues)

Nexus is a distributed **Event-Driven Order Management System** implementing the **Transactional Outbox Pattern**, **atomic conditional inventory locking**, **client idempotency keys**, **consumer deduplication**, **full Saga compensation**, an explicit **Order Finite State Machine**, **Resilience4j circuit breakers**, **exponential backoff + Dead-Letter Queues (DLQ) with event replay**, and an **interactive Distributed Failure Simulator & Live Observability Dashboard**.

Live deployment: **[https://orders.shreeharsha.online](https://orders.shreeharsha.online)**

> **Simulation Disclaimer:** All payments use an explicitly labelled **`MOCK_PAYMENT_GATEWAY`** and simulated webhooks (`MOCK_WEBHOOK_DISPATCH`). No real payments or external notifications are processed.

---

## 1. System Architectures (Local Kafka vs. Cloudflare Queues)

The repository maintains two distinct event-driven implementations and documents their architectural differences honestly rather than pretending Cloudflare Queues is Apache Kafka.

### A. Local Microservices Architecture (`docker-compose.yml`, Java 17 + Spring Boot 3.2.4 + Kafka 7.5)

```mermaid
flowchart TD
    Client["Client (Browser / API Consumer)"] -->|"Bearer JWT + Idempotency-Key + X-Correlation-Id"| GW["api-gateway :8080\nJWT Verify · Rate Limiter (60/m) · Resilience4j CB"]
    GW -->|"Forwarded Auth Headers"| OS["order-service :8081\nOrderService + CatalogPriceClient (CB + Timeout)"]
    OS -.->|"Sync Read Only (Resilience4j)"| IS["inventory-service :8082"]
    OS -->|"1 ACID Tx: Order + Idempotency + Outbox"| ODB[("order_db\nPostgreSQL 16")]
    OS -->|"OutboxRelayScheduler (150ms poll)"| Kafka["Apache Kafka 7.5 (:9092)\norders.created · inventory.* · payments.* · *.DLT"]
    Kafka --> IS
    IS -->|"Atomic UPDATE WHERE available_stock >= qty"| IDB[("inventory_db\nPostgreSQL 16")]
    Kafka --> PS["payment-service :8083\nMockPaymentGatewayClient (Resilience4j CB)"]
    PS --> PDB[("payment_db\nPostgreSQL 16")]
    Kafka --> NS["notification-service :8084\nIdempotent Event Audit"]
    NS --> NDB[("notification_db\nPostgreSQL 16")]
```

### B. Deployed Cloudflare Edge Architecture (`orders.shreeharsha.online`)

```mermaid
flowchart TD
    Browser["Browser SPA (public/)\nAuth · Idempotency · Failure Simulator\nLive Observability & DLQ Replay"] -->|"HTTPS + Bearer JWT"| Worker["Cloudflare Worker Gateway (worker/index.js)\nWebCrypto PBKDF2/HS256 · D1 Rate Limiter"]
    Worker -->|"Atomic db.batch: orders + idempotency_keys + outbox_events"| D1[("Cloudflare D1 SQLite\norder-microservices-db")]
    Worker -->|"ENV.ORDERS_QUEUE.send()"| Q1["Cloudflare Queue\nnexus-orders-created"]
    Q1 -->|"queue() stage: inventory lock"| Q2["Cloudflare Queue\nnexus-inventory-events"]
    Q2 -->|"queue() stage: MOCK_PAYMENT_GATEWAY"| Q3["Cloudflare Queue\nnexus-payment-events"]
    Q1 & Q2 & Q3 -.->|"Max Retries Exhausted (Exponential Backoff)"| DLQ["Dead-Letter Queue\nnexus-saga-dlq → dlq_events (Replayable)"]
    Q1 & Q2 & Q3 & DLQ <-->|"Conditional SQL / Dedup / Compensation"| D1
```

### Architectural Differences: Apache Kafka vs. Cloudflare Queues

| Capability | Local Stack (Apache Kafka 7.5 + PostgreSQL) | Deployed Edge (Cloudflare Queues + D1 SQLite) |
| :--- | :--- | :--- |
| **Broker Model** | Partitioned commit log with consumer-group offsets & retention replay | Pull/push managed async worker queues (`24h` free-tier retention) |
| **Ordering & Keys** | Murmur2 hash on `orderId` enforces per-order partition FIFO | Per-message batch consumer invocations (`max_batch_size: 1`) |
| **Service Isolation** | 5 separate JVMs + 4 separate PostgreSQL DBs (`01-init.sql`) | Gateway fetch handler + distinct async `queue()` stage consumers sharing D1 |
| **DLQ & Retry** | `DefaultErrorHandler` + `ExponentialBackOff` -> `*.DLT` topics | `msg.retry({ delaySeconds: 2^attempt })` -> `nexus-saga-dlq` + D1 replay |

---

## 2. Saga Choreography & Compensation Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant GW as Gateway / Order Service
    participant Outbox as Outbox / Queue 1 (orders.created)
    participant Inv as Inventory Consumer
    participant Pay as Mock Payment Consumer
    participant Comp as Compensation / Finalizer

    User->>GW: POST /api/orders (Bearer JWT, Idempotency-Key)
    GW->>GW: Verify JWT, Check Idempotency, Commit Order (CREATED) + Outbox
    GW-->>User: 202 Accepted (correlationId)
    GW->>Outbox: Publish EventEnvelope v2.0 (OrderCreated)
    Outbox->>Inv: Consume OrderCreated (Check processed_events)
    Inv->>Inv: Atomic UPDATE inventory WHERE stock >= qty
    alt Sufficient Stock
        Inv->>Pay: Emit InventoryReserved
        Pay->>Pay: Call MOCK_PAYMENT_GATEWAY (Resilience4j CB)
        alt Payment Approved
            Pay->>Comp: Emit PaymentCompleted
            Comp->>GW: Transition Order -> COMPLETED + Simulated Webhook Record
        else PAYMENT_FAIL / Decline
            Pay->>Inv: Emit PaymentFailed (with order items)
            Inv->>Inv: Atomic Compensation (stock += qty, reserved -= qty)
            Inv->>GW: Emit InventoryCompensated -> CANCELLED (COMPENSATED)
        end
    else INVENTORY_FAIL / Shortage
        Inv->>GW: Rollback multi-item Tx -> Emit InventoryFailed
    end
```

---

## 3. Core Distributed Systems Capabilities

- **Transactional Outbox (`OutboxRelayScheduler` / `outbox_events`):** `Order`, `OrderItem`, `IdempotencyRecord`, and `OutboxEvent (PENDING)` commit atomically inside a single database transaction—eliminating dual-write inconsistencies when Kafka or Cloudflare Queues experiences transient failures.
- **Explicit Order State Machine (`OrderStatus.transitionOrThrow` / `canTransitionOrderStatus`):** Validates transitions (`CREATED → INVENTORY_RESERVED → PAYMENT_COMPLETED → COMPLETED`, or `PAYMENT_FAILED → CANCELLED`) and rejects out-of-order backward transitions cleanly.
- **Atomic Conditional Inventory Reservation:** Both JPA (`@Modifying UPDATE ... WHERE availableStock >= :qty`) and D1 (`UPDATE inventory SET stock = stock - ? WHERE item_id = ? AND stock >= ?`) perform race-free stock decrements inside the storage engine, plus automatic transaction rollback on partial multi-item failure.
- **Idempotency at Edge & Consumer Layers:** Client `Idempotency-Key` prevents duplicate order creation (`200` on exact retry, `409 Conflict` on mismatched payload reuse); consumer `processed_events` tables deduplicate at-least-once deliveries.
- **Exponential Backoff, DLQ & Replay:** Consumer crashes trigger bounded exponential backoff before routing poison events to `*.DLT` / `nexus-saga-dlq` with operator replay (`POST /api/dlq/:id/replay`).
- **Distributed Failure Simulator & Real Observability:** Interactive controls inject `PAYMENT_FAIL`, `INVENTORY_FAIL`, `DUPLICATE_EVENT`, `DELAYED_EVENT` (`delaySeconds: 4`), `POISON_DLQ`, and `OUTBOX_CRASH` without hardcoded broker or latency numbers.

---

## 4. Verified Test Suites, Live Queue Results & Benchmarks

### A. Java Microservices & Testcontainers Suite (Maven inside JDK 17)

| Module | Test Suite | Verified Result | What Was Tested |
| :--- | :--- | :--- | :--- |
| `api-gateway` | `GatewaySecurityAndCircuitTest` | `2 passed` | JWT auth rejection (`401`), PBKDF2 hashing, tamper detection |
| `order-service` | `OrderServiceTest` | `3 passed` | State machine guards, ACID Outbox + Idempotency (`200/409`), crash relay recovery |
| `order-service` | `OrderSagaTestcontainersIT` | `1 passed (18.50s)` | Real Docker **PostgreSQL 16** + **Apache Kafka 7.5** happy & compensation sagas + benchmark |
| `inventory-service` | `InventoryServiceTest` | `3 passed` | **20-thread concurrency** oversell guard (`stock=5 -> 5 reserved, 15 rejected`), multi-item rollback, payment compensation & duplicate skip |
| `payment-service` | `PaymentServiceTest` | `2 passed` | `MOCK_PAYMENT_GATEWAY` settle/dedup + `PAYMENT_FAIL` event emission |
| `notification-service` | `NotificationServiceTest` | `1 passed` | Idempotent `MOCK_WEBHOOK_DISPATCH` recording |
| `worker` | `node --test tests/test_worker.mjs` | `3 passed` | State machine, WebCrypto PBKDF2/JWT, versioned `EventEnvelope` |

### B. Reproducible Benchmarks

- **Local PostgreSQL 16 + Apache Kafka 7.5 Benchmark (`NEXUS_TC_BENCHMARK`, 20 sequential orders via Testcontainers):**
  - ACID Order + Outbox commit latency: **`p50 = 12 ms`**, **`p95 = 21 ms`** (`20/20` orders committed).
  - Synchronous Kafka Outbox batch relay (`20` events): **`197 ms`** (`468 ms` end-to-end total).
  - Concurrency safety (`20` simultaneous threads contending on `stock = 5` in `InventoryServiceTest`): **`5` reserved, `15` rejected, `0` negative stock**.
- **Live Cloudflare Edge Benchmark (`https://orders.shreeharsha.online`, Cloudflare Queues + D1 `saga_traces`):**
  - End-to-end 4-stage live stage durations: `ORDER_CREATED_OUTBOX = 2 ms`, `INVENTORY_RESERVED = 948 ms`, `MOCK_PAYMENT_COMPLETED = 871 ms`, `ORDER_COMPLETED = 935 ms`.
  - Observed live Queue stage distribution across test & simulator runs: **`p50 = 862 ms`**, **`p95 = 958 ms`**, **`avg = 556 ms`**, `compensationsExecuted = 1` (verified stock restored cleanly), `duplicatesSkipped = 1`, `retriesObserved = 3` (verified `POISON_DLQ` delivery & replay recovery).
  - Postman `tests/read-timeline.postman_collection.json` assertions verified `HTTP 200` / `400` / `404` live.

---

## 5. Setup Instructions & Limitations

### Running Local Stack (`docker compose`)
```bash
git clone https://github.com/ShreeharshaNL/Event-driven-order-management-microservices.git
cd Event-driven-order-management-microservices
docker compose up -d --build
```
- API Gateway: `http://localhost:8080` (`POST /api/auth/{demo,register,login}`, `POST /api/orders`, `GET /api/inventory`)
- Services: Order (`:8081`), Inventory (`:8082`), Payment (`:8083`), Notification (`:8084`), Kafdrop UI (`:9000`)
- Run tests cleanly via Maven (or containerized Maven if host lacks `mvn`):
  ```bash
  mvn -B test -Dtest="*Test,OrderSagaTestcontainersIT" -Dsurefire.failIfNoSpecifiedTests=false
  node --test tests/test_worker.mjs
  ```

### Cloudflare Edge Provisioning (Free-Tier Compatible)
```bash
npx wrangler queues create nexus-orders-created --message-retention-period-secs 86400
npx wrangler queues create nexus-inventory-events --message-retention-period-secs 86400
npx wrangler queues create nexus-payment-events --message-retention-period-secs 86400
npx wrangler queues create nexus-saga-dlq --message-retention-period-secs 86400
npx wrangler d1 migrations apply order-microservices-db --remote
npx wrangler secret put JWT_SECRET --name order-management-microservices
npx wrangler deploy
```

### Honest Limitations
- **Simulated External Gateways:** Payment (`MOCK_PAYMENT_GATEWAY`) and notifications (`MOCK_WEBHOOK_DISPATCH`) are intentionally simulated—no real payment cards or SMTP relays are touched.
- **Gateway User Store Locally:** Local `api-gateway` keeps demo/registered user accounts in memory (`ConcurrentHashMap`) whereas Edge persists users in D1 SQLite; restarting `api-gateway` resets newly registered local accounts.
- **Queue Free-Tier Retention:** Cloudflare Free-tier Queues cap message retention at 24 hours (`86400s`), whereas local Kafka supports configurable long-term commit-log retention and offset rewinds.
- **Hot-SKU Contention:** Conditional `WHERE stock >= ?` guarantees safety under concurrency cleanly, though extreme single-SKU hot-spotting (>1k writes/sec) would eventually benefit from partitioned stock buckets.

---

## Order timeline Reference

| Request | Result |
| --- | --- |
| `GET /api/orders/:id/timeline?offset=0` | Up to eight timeline events (`idx_timeline_order`) + real `sagaTraces` |
| Invalid offset / Unauthorized or unknown order | HTTP `400` / `404` |
