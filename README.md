# Event-Driven Order Management Microservices

[![Live Demo](https://img.shields.io/badge/Live%20Demo-orders.shreeharsha.online-blue?style=for-the-badge&logo=cloudflare)](https://orders.shreeharsha.online)
[![Build Status](https://img.shields.io/badge/Build-Passing-brightgreen?style=for-the-badge&logo=githubactions)](https://github.com/ShreeharshaNL/Event-driven-order-management-microservices)
[![Architecture](https://img.shields.io/badge/Architecture-Event--Driven%20Saga-orange?style=for-the-badge)](#architecture)

An asynchronous, event-driven microservices architecture built with **Java 17, Spring Boot 3, Apache Kafka, PostgreSQL, Docker Compose, and JUnit 5**, with an interactive live edge deployment on **Cloudflare Pages + D1**.

## Architecture Overview

The system uses an **event-choreographed Saga pattern** where each microservice performs local database transactions and publishes domain events to Kafka topics. Downstream services consume these events, maintain idempotency guarantees using unique idempotency keys, and trigger subsequent stages or compensation logic.

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer / Client
    participant OrderSvc as Order Service (:8081)
    participant Kafka as Apache Kafka Broker (:9092)
    participant InvSvc as Inventory Service (:8082)
    participant PaySvc as Payment Service (:8083)
    participant NotifSvc as Notification Service (:8084)
    participant DB as Per-Service PostgreSQL

    Customer->>OrderSvc: POST /api/orders (JWT Auth)
    OrderSvc->>DB: Save Order (CREATED)
    OrderSvc->>Kafka: Publish order.created (orders.events)
    
    Kafka->>InvSvc: Consume order.created
    InvSvc->>DB: Check Stock & Idempotency Key
    alt Stock Available
        InvSvc->>DB: Reserve Inventory
        InvSvc->>Kafka: Publish inventory.reserved
    else Out of Stock
        InvSvc->>Kafka: Publish inventory.failed (Triggers Compensating Action)
    end

    Kafka->>PaySvc: Consume inventory.reserved
    PaySvc->>DB: Process Payment & Deduplicate Key
    alt Payment Succeeded
        PaySvc->>Kafka: Publish payment.completed
    else Payment Declined
        PaySvc->>Kafka: Publish payment.failed
    end

    Kafka->>NotifSvc: Consume payment.completed
    NotifSvc->>Customer: Send Email & SMS Notifications

    Kafka->>OrderSvc: Consume payment.completed
    OrderSvc->>DB: Update Order Status -> COMPLETED
    OrderSvc-->>Customer: Order Completed & Confirmed
```

## Microservices Breakdown

| Service | Port | Database | Primary Kafka Topics Produced / Consumed |
| :--- | :--- | :--- | :--- |
| **Order Service** | `8081` | `order_db` | Publishes: `orders.created`, `orders.cancelled`<br>Consumes: `payments.completed`, `payments.failed` |
| **Inventory Service** | `8082` | `inventory_db` | Publishes: `inventory.reserved`, `inventory.failed`<br>Consumes: `orders.created` |
| **Payment Service** | `8083` | `payment_db` | Publishes: `payments.completed`, `payments.failed`<br>Consumes: `inventory.reserved` |
| **Notification Service** | `8084` | `notification_db` | Consumes: `orders.created`, `payments.completed`, `payments.failed` |

## Key Features

- **Decoupled Event Choreography:** High-throughput non-blocking architecture using Kafka partitions.
- **Strict Idempotency:** Every event carries a UUID `idempotencyKey` stored in `processed_events` table before execution to prevent double charges and duplicate inventory deductions.
- **Resilience & Retry Policies:** Configurable exponential backoff retries with Dead-Letter Queues (DLQ) for poison pill messages.
- **Per-Service Schema Isolation:** Dedicated PostgreSQL databases avoiding cross-service database coupling.
- **JWT & Role-Based Access Control (RBAC):** `ROLE_USER` for placing orders; `ROLE_ADMIN` for inventory restocking and event stream inspection.
- **Dockerized Multi-Container Setup:** One-command startup via `docker compose up` with Zookeeper, Kafka, Kafdrop UI, and PostgreSQL.
- **Live Cloudflare Edge Deployment:** Interactive live visualizer running at [https://orders.shreeharsha.online](https://orders.shreeharsha.online) backed by Cloudflare D1 SQL.

## Running Locally

### 1. Prerequisites
- Docker & Docker Compose
- Java 17+
- Maven 3.8+

### 2. Start Infrastructure and Services
```bash
# Clone the repository
git clone https://github.com/ShreeharshaNL/Event-driven-order-management-microservices.git
cd Event-driven-order-management-microservices

# Spin up Kafka, Kafdrop, PostgreSQL, and all 4 microservices
docker compose up -d --build
```

- Kafdrop Web UI: `http://localhost:9000`
- Order Service API: `http://localhost:8081/api/orders`
- Inventory Service: `http://localhost:8082/api/inventory`
- Payment Service: `http://localhost:8083/api/payments`
- Notification Service: `http://localhost:8084/api/notifications`

### 3. Run Unit & Integration Tests
```bash
mvn clean test
```

## REST API Specification

### Place Order
```http
POST /api/orders
Authorization: Bearer <JWT_TOKEN>
Content-Type: application/json

{
  "userId": "user-1",
  "shippingAddress": "123 Tech Park, Mysuru, Karnataka",
  "items": [
    { "itemId": "prod-1", "quantity": 1, "unitPrice": 1999.00 }
  ]
}
```

### Response
```json
{
  "id": "ord-8f921a4e-128b",
  "userId": "user-1",
  "totalAmount": 1999.00,
  "status": "CREATED",
  "createdAt": "2026-11-26T22:50:00"
}
```

## Order timeline

An order card opens the recorded event sequence for that order. Entries include event type, stored status, and timestamp. Orders without matching event rows show an empty state.

| Request | Result |
| --- | --- |
| `GET /api/orders/:id/timeline?offset=0` | Up to eight events ordered by creation time, then row ID. |
| Next page | Pass the previous `nextOffset` as `offset`. The last page returns `nextOffset: null`. |
| Invalid offset | HTTP 400. |
| Unknown order ID | HTTP 404. |

D1 uses `idx_timeline_order(aggregate_id, created_at)` for the lookup. Apply the migration with `npx wrangler d1 migrations apply order-microservices-db --remote`. Event naming follows the lifecycle distinctions in the [Medusa events reference](https://docs.medusajs.com/resources/events-reference).
