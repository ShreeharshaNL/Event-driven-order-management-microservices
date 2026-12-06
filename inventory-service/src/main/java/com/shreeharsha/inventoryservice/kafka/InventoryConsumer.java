package com.shreeharsha.inventoryservice.kafka;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shreeharsha.inventoryservice.model.DeadLetterRecord;
import com.shreeharsha.inventoryservice.repository.DeadLetterRepository;
import com.shreeharsha.inventoryservice.service.InventoryReservationService;
import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class InventoryConsumer {
    private static final Logger log = LoggerFactory.getLogger(InventoryConsumer.class);
    private final InventoryReservationService reservationService;
    private final DeadLetterRepository dlqRepo;
    private final KafkaTemplate<String, Object> kafkaTemplate;
    private final ObjectMapper objectMapper;

    public InventoryConsumer(
            InventoryReservationService reservationService,
            DeadLetterRepository dlqRepo,
            KafkaTemplate<String, Object> kafkaTemplate,
            ObjectMapper objectMapper
    ) {
        this.reservationService = reservationService;
        this.dlqRepo = dlqRepo;
        this.kafkaTemplate = kafkaTemplate;
        this.objectMapper = objectMapper;
    }

    @KafkaListener(topics = SagaTopics.ORDERS_CREATED, groupId = "inventory-service-group")
    public void handleOrderCreated(EventEnvelope envelope) {
        if (envelope == null || envelope.getAggregateId() == null) return;
        String orderId = envelope.getAggregateId();
        String failureMode = envelope.getFailureMode() == null ? "NONE" : envelope.getFailureMode();

        if ("POISON_DLQ".equalsIgnoreCase(failureMode)) {
            log.warn("Simulating poison consumer crash for order {} -> triggering exponential backoff + DLT", orderId);
            throw new IllegalStateException("Simulated downstream crash for DLQ test: " + orderId);
        }

        String dedupKey = "INV_RESERVE:" + (envelope.getEventId() != null ? envelope.getEventId() : orderId);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) envelope.getPayload().get("items");

        if ("INVENTORY_FAIL".equalsIgnoreCase(failureMode)) {
            reservationService.recordNonReservingOutcome(dedupKey, "InventoryFailed", orderId);
            emitFailure(envelope, "Simulated inventory shortage fault injected");
            return;
        }

        try {
            boolean reservedNow = reservationService.tryReserveAtomic(dedupKey, envelope.getEventType(), orderId, items);
            if (!reservedNow) {
                log.info("Skipping duplicate inventory reservation event {}", dedupKey);
                return;
            }
            Map<String, Object> reservedPayload = new HashMap<>(envelope.getPayload());
            reservedPayload.put("status", "RESERVED");
            EventEnvelope out = EventEnvelope.create(
                    "InventoryReserved",
                    orderId,
                    envelope.getCorrelationId(),
                    envelope.getIdempotencyKey(),
                    "inventory-service",
                    failureMode,
                    reservedPayload
            );
            kafkaTemplate.send(SagaTopics.INVENTORY_RESERVED, orderId, out);
            log.info("Atomically reserved inventory for order {}", orderId);
        } catch (InventoryReservationService.OutOfStockException ex) {
            reservationService.recordNonReservingOutcome(dedupKey, "InventoryFailed", orderId);
            emitFailure(envelope, ex.getMessage());
        }
    }

    @KafkaListener(topics = SagaTopics.PAYMENTS_FAILED, groupId = "inventory-service-group")
    public void handlePaymentFailedCompensation(EventEnvelope envelope) {
        if (envelope == null || envelope.getAggregateId() == null) return;
        String orderId = envelope.getAggregateId();
        String dedupKey = "INV_COMP:" + (envelope.getEventId() != null ? envelope.getEventId() : orderId);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) envelope.getPayload().get("items");

        boolean compensated = reservationService.compensateReleaseAtomic(dedupKey, orderId, items);
        if (!compensated) return;

        EventEnvelope compEvent = EventEnvelope.create(
                "InventoryCompensated",
                orderId,
                envelope.getCorrelationId(),
                envelope.getIdempotencyKey(),
                "inventory-service",
                "NONE",
                Map.of("orderId", orderId, "compensatedItems", items == null ? List.of() : items)
        );
        kafkaTemplate.send(SagaTopics.INVENTORY_COMPENSATED, orderId, compEvent);
        log.info("Compensated (released) reserved stock for failed payment order {}", orderId);
    }

    @KafkaListener(topics = SagaTopics.ORDERS_CREATED_DLT, groupId = "inventory-dlt-group")
    public void handleOrdersCreatedDlt(EventEnvelope envelope) {
        try {
            String json = objectMapper.writeValueAsString(envelope);
            dlqRepo.save(new DeadLetterRecord(SagaTopics.ORDERS_CREATED, envelope.getAggregateId(), envelope.getEventId(), json));
            log.error("Persisted dead-lettered event {} for order {}", envelope.getEventId(), envelope.getAggregateId());
        } catch (Exception e) {
            log.error("Failed persisting DLT event", e);
        }
    }

    private void emitFailure(EventEnvelope source, String reason) {
        EventEnvelope failed = EventEnvelope.create(
                "InventoryFailed",
                source.getAggregateId(),
                source.getCorrelationId(),
                source.getIdempotencyKey(),
                "inventory-service",
                "NONE",
                Map.of("orderId", source.getAggregateId(), "reason", reason)
        );
        kafkaTemplate.send(SagaTopics.INVENTORY_FAILED, source.getAggregateId(), failed);
    }
}
