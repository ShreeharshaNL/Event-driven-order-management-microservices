package com.shreeharsha.notificationservice.model;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "notifications")
public class Notification {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;

    @Column(unique = true)
    private String eventId;

    private String orderId;
    private String correlationId;
    private String channel; // MOCK_WEBHOOK_DISPATCH
    private String title;
    private String message;
    private String deliveryStatus = "SIMULATED_RECORDED";
    private LocalDateTime timestamp = LocalDateTime.now();

    public Notification() {}

    public Notification(String eventId, String orderId, String correlationId, String channel, String title, String message) {
        this.eventId = eventId;
        this.orderId = orderId;
        this.correlationId = correlationId;
        this.channel = channel;
        this.title = title;
        this.message = message;
    }

    public String getId() { return id; }
    public String getEventId() { return eventId; }
    public String getOrderId() { return orderId; }
    public String getCorrelationId() { return correlationId; }
    public String getChannel() { return channel; }
    public String getTitle() { return title; }
    public String getMessage() { return message; }
    public String getDeliveryStatus() { return deliveryStatus; }
    public LocalDateTime getTimestamp() { return timestamp; }
}
