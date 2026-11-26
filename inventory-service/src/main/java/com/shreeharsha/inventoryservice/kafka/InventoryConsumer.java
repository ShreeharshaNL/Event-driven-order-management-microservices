package com.shreeharsha.inventoryservice.kafka;

import com.shreeharsha.inventoryservice.model.InventoryItem;
import com.shreeharsha.inventoryservice.model.ProcessedEvent;
import com.shreeharsha.inventoryservice.repository.InventoryRepository;
import com.shreeharsha.inventoryservice.repository.ProcessedEventRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.Optional;

@Service
public class InventoryConsumer {
    private static final Logger log = LoggerFactory.getLogger(InventoryConsumer.class);
    private final InventoryRepository inventoryRepository;
    private final ProcessedEventRepository processedEventRepository;
    private final KafkaTemplate<String, Object> kafkaTemplate;

    public InventoryConsumer(InventoryRepository inventoryRepository,
                             ProcessedEventRepository processedEventRepository,
                             KafkaTemplate<String, Object> kafkaTemplate) {
        this.inventoryRepository = inventoryRepository;
        this.processedEventRepository = processedEventRepository;
        this.kafkaTemplate = kafkaTemplate;
    }

    @KafkaListener(topics = "orders.created", groupId = "inventory-service-group")
    @Transactional
    public void handleOrderCreated(Map<String, Object> payload) {
        String orderId = (String) payload.get("orderId");
        String idempotencyKey = (String) payload.get("idempotencyKey");

        if (idempotencyKey != null && processedEventRepository.existsById(idempotencyKey)) {
            log.warn("Duplicate order event skipped by idempotency key: {}", idempotencyKey);
            return;
        }

        log.info("Processing inventory reservation for order: {}", orderId);
        // Save idempotent record
        if (idempotencyKey != null) {
            processedEventRepository.save(new ProcessedEvent(idempotencyKey, "ORDER_CREATED", orderId));
        }

        // Publish inventory reserved event
        kafkaTemplate.send("inventory.reserved", orderId, Map.of(
            "orderId", orderId,
            "status", "RESERVED",
            "timestamp", System.currentTimeMillis()
        ));
    }
}
