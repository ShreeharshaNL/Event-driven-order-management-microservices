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

    @Column(unique = true, nullable = false)
    private String orderId;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal amount;

    private String paymentGateway = "MOCK_PAYMENT_GATEWAY";
    private String status; // COMPLETED | FAILED
    private String transactionId;
    private String correlationId;
    private String failureReason;
    private LocalDateTime createdAt = LocalDateTime.now();

    public Payment() {}

    public Payment(String orderId, BigDecimal amount, String paymentGateway, String status, String transactionId, String correlationId, String failureReason) {
        this.orderId = orderId;
        this.amount = amount;
        this.paymentGateway = paymentGateway;
        this.status = status;
        this.transactionId = transactionId;
        this.correlationId = correlationId;
        this.failureReason = failureReason;
    }

    public String getId() { return id; }
    public String getOrderId() { return orderId; }
    public BigDecimal getAmount() { return amount; }
    public String getPaymentGateway() { return paymentGateway; }
    public String getStatus() { return status; }
    public String getTransactionId() { return transactionId; }
    public String getCorrelationId() { return correlationId; }
    public String getFailureReason() { return failureReason; }
}
