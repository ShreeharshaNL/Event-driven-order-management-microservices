package com.shreeharsha.inventoryservice;

import com.shreeharsha.inventoryservice.model.InventoryItem;
import com.shreeharsha.inventoryservice.repository.InventoryRepository;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.math.BigDecimal;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

public class InventoryServiceTest {
    @Test
    void testInventoryStockLookup() {
        InventoryRepository repo = Mockito.mock(InventoryRepository.class);
        InventoryItem item = new InventoryItem("prod-1", "MacBook Pro", "MBP", new BigDecimal("1999.00"), 10);
        Mockito.when(repo.findById("prod-1")).thenReturn(Optional.of(item));

        Optional<InventoryItem> found = repo.findById("prod-1");
        assertTrue(found.isPresent());
        assertEquals(10, found.get().getAvailableStock());
    }
}
