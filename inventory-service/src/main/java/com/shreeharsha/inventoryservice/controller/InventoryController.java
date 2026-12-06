package com.shreeharsha.inventoryservice.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shreeharsha.inventoryservice.model.DeadLetterRecord;
import com.shreeharsha.inventoryservice.model.InventoryItem;
import com.shreeharsha.inventoryservice.repository.DeadLetterRepository;
import com.shreeharsha.inventoryservice.repository.InventoryRepository;
import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import org.springframework.http.ResponseEntity;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class InventoryController {
    private final InventoryRepository inventoryRepository;
    private final DeadLetterRepository dlqRepository;
    private final KafkaTemplate<String, Object> kafkaTemplate;
    private final ObjectMapper objectMapper;

    public InventoryController(
            InventoryRepository inventoryRepository,
            DeadLetterRepository dlqRepository,
            KafkaTemplate<String, Object> kafkaTemplate,
            ObjectMapper objectMapper
    ) {
        this.inventoryRepository = inventoryRepository;
        this.dlqRepository = dlqRepository;
        this.kafkaTemplate = kafkaTemplate;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/inventory")
    public ResponseEntity<Map<String, Object>> listInventory() {
        List<InventoryItem> items = inventoryRepository.findAll();
        return ResponseEntity.ok(Map.of("success", true, "items", items));
    }

    @GetMapping("/inventory/{itemId}")
    public ResponseEntity<InventoryItem> getItem(@PathVariable String itemId) {
        return inventoryRepository.findById(itemId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/dlq")
    public ResponseEntity<Map<String, Object>> listDlq() {
        return ResponseEntity.ok(Map.of("success", true, "events", dlqRepository.findTop20ByOrderByCreatedAtDesc()));
    }

    @PostMapping("/dlq/{id}/replay")
    public ResponseEntity<Map<String, Object>> replayDlq(@PathVariable String id) throws Exception {
        DeadLetterRecord rec = dlqRepository.findById(id).orElse(null);
        if (rec == null) return ResponseEntity.notFound().build();
        EventEnvelope env = objectMapper.readValue(rec.getPayloadJson(), EventEnvelope.class);
        env.setFailureMode("NONE");
        env.setAttempt(env.getAttempt() + 1);
        kafkaTemplate.send(SagaTopics.ORDERS_CREATED, rec.getAggregateId(), env);
        rec.setStatus("REPLAYED");
        dlqRepository.save(rec);
        return ResponseEntity.ok(Map.of("success", true, "replayedId", id, "status", "REPLAYED"));
    }
}
