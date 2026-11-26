package com.shreeharsha.inventoryservice.model;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "processed_events")
public class ProcessedEvent {
    @Id
    private String idempotencyKey;
    private String eventType;
    private String aggregateId;
    private LocalDateTime processedAt = LocalDateTime.now();

    public ProcessedEvent() {}
    public ProcessedEvent(String idempotencyKey, String eventType, String aggregateId) {
        this.idempotencyKey = idempotencyKey;
        this.eventType = eventType;
        this.aggregateId = aggregateId;
    }
    public String getIdempotencyKey() { return idempotencyKey; }
    public String getEventType() { return eventType; }
    public String getAggregateId() { return aggregateId; }
    public LocalDateTime getProcessedAt() { return processedAt; }
}
