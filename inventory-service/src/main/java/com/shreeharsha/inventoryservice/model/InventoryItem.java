package com.shreeharsha.inventoryservice.model;

import jakarta.persistence.*;
import java.math.BigDecimal;

@Entity
@Table(name = "inventory")
public class InventoryItem {
    @Id
    private String itemId;
    private String name;
    @Column(unique = true, nullable = false)
    private String sku;
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal price;
    @Column(nullable = false)
    private Integer availableStock;
    @Column(nullable = false)
    private Integer reservedStock = 0;

    @Version
    private Long version;

    public InventoryItem() {}

    public InventoryItem(String itemId, String name, String sku, BigDecimal price, Integer availableStock) {
        this.itemId = itemId;
        this.name = name;
        this.sku = sku;
        this.price = price;
        this.availableStock = availableStock;
        this.reservedStock = 0;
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
    public Long getVersion() { return version; }
}
