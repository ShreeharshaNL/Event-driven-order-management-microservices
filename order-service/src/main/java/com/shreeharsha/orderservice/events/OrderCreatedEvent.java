package com.shreeharsha.orderservice.events;

import java.math.BigDecimal;
import java.util.List;

public class OrderCreatedEvent {
    private String orderId;
    private String userId;
    private BigDecimal totalAmount;
    private String idempotencyKey;
    private List<ItemDetail> items;

    public static class ItemDetail {
        private String itemId;
        private Integer quantity;
        public ItemDetail() {}
        public ItemDetail(String itemId, Integer quantity) {
            this.itemId = itemId;
            this.quantity = quantity;
        }
        public String getItemId() { return itemId; }
        public Integer getQuantity() { return quantity; }
    }

    public OrderCreatedEvent() {}
    public OrderCreatedEvent(String orderId, String userId, BigDecimal totalAmount, String idempotencyKey, List<ItemDetail> items) {
        this.orderId = orderId;
        this.userId = userId;
        this.totalAmount = totalAmount;
        this.idempotencyKey = idempotencyKey;
        this.items = items;
    }

    public String getOrderId() { return orderId; }
    public String getUserId() { return userId; }
    public BigDecimal getTotalAmount() { return totalAmount; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public List<ItemDetail> getItems() { return items; }
}
