package com.shreeharsha.paymentservice.model;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "payments")
public class Payment {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;
    private String orderId;
    private BigDecimal amount;
    private String paymentMethod;
    private String status; // PENDING, COMPLETED, FAILED
    private String transactionId;
    private LocalDateTime createdAt = LocalDateTime.now();

    public Payment() {}
    public Payment(String orderId, BigDecimal amount, String paymentMethod, String status, String transactionId) {
        this.orderId = orderId;
        this.amount = amount;
        this.paymentMethod = paymentMethod;
        this.status = status;
        this.transactionId = transactionId;
    }
    public String getId() { return id; }
    public String getOrderId() { return orderId; }
    public BigDecimal getAmount() { return amount; }
    public String getPaymentMethod() { return paymentMethod; }
    public String getStatus() { return status; }
    public String getTransactionId() { return transactionId; }
}
