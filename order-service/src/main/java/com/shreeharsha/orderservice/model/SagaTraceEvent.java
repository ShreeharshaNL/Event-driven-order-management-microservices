package com.shreeharsha.orderservice.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "saga_traces", indexes = {
    @Index(name = "idx_saga_order_created", columnList = "orderId, createdAt")
})
public class SagaTraceEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;

    @Column(nullable = false)
    private String orderId;

    @Column(nullable = false)
    private String correlationId;

    @Column(nullable = false)
    private String step;

    @Column(nullable = false)
    private String serviceName;

    @Column(nullable = false)
    private String status;

    private long durationMs;
    private int attempt = 1;
    private boolean compensation;
    private String detail;
    private Instant createdAt = Instant.now();

    public SagaTraceEvent() {}

    public SagaTraceEvent(String orderId, String correlationId, String step, String serviceName, String status, long durationMs, int attempt, boolean compensation, String detail) {
        this.orderId = orderId;
        this.correlationId = correlationId;
        this.step = step;
        this.serviceName = serviceName;
        this.status = status;
        this.durationMs = durationMs;
        this.attempt = attempt;
        this.compensation = compensation;
        this.detail = detail;
    }

    public String getId() { return id; }
    public String getOrderId() { return orderId; }
    public String getCorrelationId() { return correlationId; }
    public String getStep() { return step; }
    public String getServiceName() { return serviceName; }
    public String getStatus() { return status; }
    public long getDurationMs() { return durationMs; }
    public int getAttempt() { return attempt; }
    public boolean isCompensation() { return compensation; }
    public String getDetail() { return detail; }
    public Instant getCreatedAt() { return createdAt; }
}
