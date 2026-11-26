package com.shreeharsha.notificationservice.model;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "notifications")
public class Notification {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;
    private String orderId;
    private String channel;
    private String title;
    private String message;
    private LocalDateTime timestamp = LocalDateTime.now();

    public Notification() {}
    public Notification(String orderId, String channel, String title, String message) {
        this.orderId = orderId;
        this.channel = channel;
        this.title = title;
        this.message = message;
    }
    public String getId() { return id; }
    public String getOrderId() { return orderId; }
    public String getChannel() { return channel; }
    public String getTitle() { return title; }
    public String getMessage() { return message; }
    public LocalDateTime getTimestamp() { return timestamp; }
}
