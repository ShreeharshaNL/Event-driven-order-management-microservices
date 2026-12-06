package com.shreeharsha.notificationservice.kafka;

import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import com.shreeharsha.notificationservice.model.Notification;
import com.shreeharsha.notificationservice.repository.NotificationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationConsumer {
    private static final Logger log = LoggerFactory.getLogger(NotificationConsumer.class);
    private final NotificationRepository repo;

    public NotificationConsumer(NotificationRepository repo) {
        this.repo = repo;
    }

    @KafkaListener(
            topics = {
                    SagaTopics.PAYMENTS_COMPLETED,
                    SagaTopics.PAYMENTS_FAILED,
                    SagaTopics.INVENTORY_FAILED,
                    SagaTopics.INVENTORY_COMPENSATED
            },
            groupId = "notification-service-group"
    )
    @Transactional
    public void handleSagaOutcome(EventEnvelope envelope) {
        if (envelope == null || envelope.getEventId() == null) return;
        if (repo.existsByEventId(envelope.getEventId())) {
            return;
        }
        String orderId = envelope.getAggregateId();
        String title = switch (envelope.getEventType()) {
            case "PaymentCompleted" -> "Order Authorized (Mock Payment)";
            case "PaymentFailed" -> "Order Payment Declined (Mock Gateway)";
            case "InventoryCompensated" -> "Inventory Reservation Compensated";
            default -> "Order Inventory Insufficient";
        };
        Notification n = new Notification(
                envelope.getEventId(),
                orderId,
                envelope.getCorrelationId(),
                "MOCK_WEBHOOK_DISPATCH",
                title,
                "Recorded simulated saga event " + envelope.getEventType() + " for order " + orderId
        );
        repo.save(n);
        log.info("Recorded {} audit notice for order {}", envelope.getEventType(), orderId);
    }
}
