package com.shreeharsha.orderservice.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import java.util.List;

public class OrderRequest {
    @NotBlank(message = "shippingAddress is required")
    @Size(min = 3, max = 250)
    private String shippingAddress;

    private String failureMode = "NONE";

    @Valid
    @NotEmpty(message = "Order must contain at least one item")
    private List<OrderItemDto> items;

    public static class OrderItemDto {
        @NotBlank(message = "itemId is required")
        private String itemId;

        @Min(value = 1, message = "quantity must be >= 1")
        @Max(value = 100, message = "quantity must be <= 100")
        private Integer quantity;

        public String getItemId() { return itemId; }
        public void setItemId(String itemId) { this.itemId = itemId; }
        public Integer getQuantity() { return quantity; }
        public void setQuantity(Integer quantity) { this.quantity = quantity; }
    }

    public String getShippingAddress() { return shippingAddress; }
    public void setShippingAddress(String shippingAddress) { this.shippingAddress = shippingAddress; }
    public String getFailureMode() { return failureMode; }
    public void setFailureMode(String failureMode) { this.failureMode = failureMode; }
    public List<OrderItemDto> getItems() { return items; }
    public void setItems(List<OrderItemDto> items) { this.items = items; }
}
