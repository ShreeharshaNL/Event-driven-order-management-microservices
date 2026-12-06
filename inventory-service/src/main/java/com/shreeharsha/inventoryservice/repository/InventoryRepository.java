package com.shreeharsha.inventoryservice.repository;

import com.shreeharsha.inventoryservice.model.InventoryItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InventoryRepository extends JpaRepository<InventoryItem, String> {
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE InventoryItem i SET i.availableStock = i.availableStock - :qty, i.reservedStock = i.reservedStock + :qty WHERE i.itemId = :itemId AND i.availableStock >= :qty")
    int reserveStockAtomic(@Param("itemId") String itemId, @Param("qty") int qty);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE InventoryItem i SET i.availableStock = i.availableStock + :qty, i.reservedStock = i.reservedStock - :qty WHERE i.itemId = :itemId AND i.reservedStock >= :qty")
    int releaseReservedAtomic(@Param("itemId") String itemId, @Param("qty") int qty);
}
