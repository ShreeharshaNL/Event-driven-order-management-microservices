package com.shreeharsha.inventoryservice.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "dlq_events")
public class DeadLetterRecord {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;
    private String sourceTopic;
    private String aggregateId;
    private String eventId;
    @Lob
    private String payloadJson;
    private String status = "DEAD_LETTERED"; // DEAD_LETTERED | REPLAYED
    private Instant createdAt = Instant.now();

    public DeadLetterRecord() {}

    public DeadLetterRecord(String sourceTopic, String aggregateId, String eventId, String payloadJson) {
        this.sourceTopic = sourceTopic;
        this.aggregateId = aggregateId;
        this.eventId = eventId;
        this.payloadJson = payloadJson;
    }

    public String getId() { return id; }
    public String getSourceTopic() { return sourceTopic; }
    public String getAggregateId() { return aggregateId; }
    public String getEventId() { return eventId; }
    public String getPayloadJson() { return payloadJson; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Instant getCreatedAt() { return createdAt; }
}
