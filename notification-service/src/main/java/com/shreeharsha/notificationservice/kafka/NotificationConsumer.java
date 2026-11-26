package com.shreeharsha.notificationservice.kafka;

import com.shreeharsha.notificationservice.model.Notification;
import com.shreeharsha.notificationservice.repository.NotificationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Service;

import java.util.Map;

@Service
public class NotificationConsumer {
    private static final Logger log = LoggerFactory.getLogger(NotificationConsumer.class);
    private final NotificationRepository notificationRepository;

    public NotificationConsumer(NotificationRepository notificationRepository) {
        this.notificationRepository = notificationRepository;
    }

    @KafkaListener(topics = "payments.completed", groupId = "notification-service-group")
    public void notifyOrderSuccess(Map<String, Object> payload) {
        String orderId = (String) payload.get("orderId");
        log.info("Dispatching email/SMS notifications for order: {}", orderId);
        notificationRepository.save(new Notification(
            orderId,
            "EMAIL",
            "Order Confirmed!",
            "Your order " + orderId + " has been verified and payment processed successfully."
        ));
    }
}
