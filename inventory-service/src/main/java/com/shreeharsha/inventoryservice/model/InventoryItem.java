package com.shreeharsha.inventoryservice.model;

import jakarta.persistence.*;
import java.math.BigDecimal;

@Entity
@Table(name = "inventory_items")
public class InventoryItem {
    @Id
    private String itemId;
    private String name;
    private String sku;
    private BigDecimal price;
    private Integer availableStock;
    private Integer reservedStock = 0;

    public InventoryItem() {}
    public InventoryItem(String itemId, String name, String sku, BigDecimal price, Integer availableStock) {
        this.itemId = itemId;
        this.name = name;
        this.sku = sku;
        this.price = price;
        this.availableStock = availableStock;
    }

    public String getItemId() { return itemId; }
    public void setItemId(String itemId) { this.itemId = itemId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getSku() { return sku; }
    public void setSku(String sku) { this.sku = sku; }
    public BigDecimal getPrice() { return price; }
    public void setPrice(BigDecimal price) { this.price = price; }
    public Integer getAvailableStock() { return availableStock; }
    public void setAvailableStock(Integer availableStock) { this.availableStock = availableStock; }
    public Integer getReservedStock() { return reservedStock; }
    public void setReservedStock(Integer reservedStock) { this.reservedStock = reservedStock; }
}
