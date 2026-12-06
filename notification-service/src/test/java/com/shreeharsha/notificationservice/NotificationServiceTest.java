package com.shreeharsha.notificationservice;

import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.notificationservice.kafka.NotificationConsumer;
import com.shreeharsha.notificationservice.model.Notification;
import com.shreeharsha.notificationservice.repository.NotificationRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

public class NotificationServiceTest {
    @Test
    void recordsSimulatedNotificationIdempotently() {
        NotificationRepository repo = Mockito.mock(NotificationRepository.class);
        NotificationConsumer consumer = new NotificationConsumer(repo);

        EventEnvelope evt = EventEnvelope.create(
                "PaymentCompleted", "ord-9", "corr-9", "idem-9", "payment-service", "NONE", Map.of()
        );
        Mockito.when(repo.existsByEventId(evt.getEventId())).thenReturn(false).thenReturn(true);

        consumer.handleSagaOutcome(evt);
        consumer.handleSagaOutcome(evt); // duplicate redelivery ignored

        ArgumentCaptor<Notification> cap = ArgumentCaptor.forClass(Notification.class);
        Mockito.verify(repo, Mockito.times(1)).save(cap.capture());
        assertEquals("MOCK_WEBHOOK_DISPATCH", cap.getValue().getChannel());
        assertEquals("SIMULATED_RECORDED", cap.getValue().getDeliveryStatus());
    }
}
