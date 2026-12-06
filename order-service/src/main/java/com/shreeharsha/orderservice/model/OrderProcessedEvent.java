package com.shreeharsha.orderservice.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "processed_events")
public class OrderProcessedEvent {
    @Id
    private String eventId;

    @Column(nullable = false)
    private String eventType;

    @Column(nullable = false)
    private String aggregateId;

    private Instant processedAt = Instant.now();

    public OrderProcessedEvent() {}

    public OrderProcessedEvent(String eventId, String eventType, String aggregateId) {
        this.eventId = eventId;
        this.eventType = eventType;
        this.aggregateId = aggregateId;
    }

    public String getEventId() { return eventId; }
    public String getEventType() { return eventType; }
    public String getAggregateId() { return aggregateId; }
    public Instant getProcessedAt() { return processedAt; }
}
