package com.shreeharsha.nexuscommon.event;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

public class EventEnvelope {
    public static final String CURRENT_SCHEMA_VERSION = "2.0";

    private String schemaVersion = CURRENT_SCHEMA_VERSION;
    private String eventId;
    private String eventType;
    private String aggregateId;
    private String correlationId;
    private String idempotencyKey;
    private String sourceService;
    private String failureMode;
    private int attempt = 1;
    private String occurredAt;
    private Map<String, Object> payload = new HashMap<>();

    public EventEnvelope() {}

    public static EventEnvelope create(
            String eventType,
            String aggregateId,
            String correlationId,
            String idempotencyKey,
            String sourceService,
            String failureMode,
            Map<String, Object> payload
    ) {
        EventEnvelope env = new EventEnvelope();
        env.setSchemaVersion(CURRENT_SCHEMA_VERSION);
        env.setEventId("evt-" + UUID.randomUUID());
        env.setEventType(eventType);
        env.setAggregateId(aggregateId);
        env.setCorrelationId(correlationId != null ? correlationId : "corr-" + UUID.randomUUID());
        env.setIdempotencyKey(idempotencyKey);
        env.setSourceService(sourceService);
        env.setFailureMode(failureMode == null ? "NONE" : failureMode);
        env.setAttempt(1);
        env.setOccurredAt(Instant.now().toString());
        env.setPayload(payload != null ? new HashMap<>(payload) : new HashMap<>());
        return env;
    }

    public String getSchemaVersion() { return schemaVersion; }
    public void setSchemaVersion(String schemaVersion) { this.schemaVersion = schemaVersion; }
    public String getEventId() { return eventId; }
    public void setEventId(String eventId) { this.eventId = eventId; }
    public String getEventType() { return eventType; }
    public void setEventType(String eventType) { this.eventType = eventType; }
    public String getAggregateId() { return aggregateId; }
    public void setAggregateId(String aggregateId) { this.aggregateId = aggregateId; }
    public String getCorrelationId() { return correlationId; }
    public void setCorrelationId(String correlationId) { this.correlationId = correlationId; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public void setIdempotencyKey(String idempotencyKey) { this.idempotencyKey = idempotencyKey; }
    public String getSourceService() { return sourceService; }
    public void setSourceService(String sourceService) { this.sourceService = sourceService; }
    public String getFailureMode() { return failureMode; }
    public void setFailureMode(String failureMode) { this.failureMode = failureMode; }
    public int getAttempt() { return attempt; }
    public void setAttempt(int attempt) { this.attempt = attempt; }
    public String getOccurredAt() { return occurredAt; }
    public void setOccurredAt(String occurredAt) { this.occurredAt = occurredAt; }
    public Map<String, Object> getPayload() { return payload; }
    public void setPayload(Map<String, Object> payload) { this.payload = payload; }
}
