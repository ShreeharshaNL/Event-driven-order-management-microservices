package com.shreeharsha.inventoryservice.service;

import com.shreeharsha.inventoryservice.model.ProcessedEvent;
import com.shreeharsha.inventoryservice.repository.InventoryRepository;
import com.shreeharsha.inventoryservice.repository.ProcessedEventRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

@Service
public class InventoryReservationService {
    private final InventoryRepository inventoryRepository;
    private final ProcessedEventRepository processedEventRepository;

    public static class OutOfStockException extends RuntimeException {
        public OutOfStockException(String message) { super(message); }
    }

    public InventoryReservationService(
            InventoryRepository inventoryRepository,
            ProcessedEventRepository processedEventRepository
    ) {
        this.inventoryRepository = inventoryRepository;
        this.processedEventRepository = processedEventRepository;
    }

    @Transactional
    public boolean tryReserveAtomic(String dedupKey, String eventType, String orderId, List<Map<String, Object>> items) {
        if (processedEventRepository.existsById(dedupKey)) {
            return false; // already processed idempotently
        }
        if (items == null || items.isEmpty()) {
            throw new OutOfStockException("Order has no items");
        }
        for (Map<String, Object> item : items) {
            String itemId = String.valueOf(item.get("itemId"));
            int qty = ((Number) item.get("quantity")).intValue();
            int updated = inventoryRepository.reserveStockAtomic(itemId, qty);
            if (updated == 0) {
                throw new OutOfStockException("Insufficient available stock for item " + itemId);
            }
        }
        processedEventRepository.save(new ProcessedEvent(dedupKey, eventType, orderId));
        return true;
    }

    @Transactional
    public boolean compensateReleaseAtomic(String dedupKey, String orderId, List<Map<String, Object>> items) {
        if (processedEventRepository.existsById(dedupKey)) {
            return false;
        }
        if (items != null) {
            for (Map<String, Object> item : items) {
                String itemId = String.valueOf(item.get("itemId"));
                int qty = ((Number) item.get("quantity")).intValue();
                inventoryRepository.releaseReservedAtomic(itemId, qty);
            }
        }
        processedEventRepository.save(new ProcessedEvent(dedupKey, "InventoryCompensated", orderId));
        return true;
    }

    @Transactional
    public void recordNonReservingOutcome(String dedupKey, String eventType, String orderId) {
        if (!processedEventRepository.existsById(dedupKey)) {
            processedEventRepository.save(new ProcessedEvent(dedupKey, eventType, orderId));
        }
    }
}
