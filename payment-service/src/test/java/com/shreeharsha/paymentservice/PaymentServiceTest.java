package com.shreeharsha.paymentservice;

import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import com.shreeharsha.paymentservice.kafka.PaymentConsumer;
import com.shreeharsha.paymentservice.model.Payment;
import com.shreeharsha.paymentservice.repository.PaymentRepository;
import com.shreeharsha.paymentservice.service.MockPaymentGatewayClient;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.kafka.core.KafkaTemplate;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;

public class PaymentServiceTest {
    @Test
    @SuppressWarnings("unchecked")
    void authorizesMockPaymentAndDeduplicatesOrder() {
        PaymentRepository repo = Mockito.mock(PaymentRepository.class);
        KafkaTemplate<String, Object> kafka = Mockito.mock(KafkaTemplate.class);
        MockPaymentGatewayClient client = new MockPaymentGatewayClient();
        PaymentConsumer consumer = new PaymentConsumer(repo, kafka, client);

        Mockito.when(repo.findByOrderId("ord-1")).thenReturn(Optional.empty());
        EventEnvelope env = EventEnvelope.create(
                "InventoryReserved", "ord-1", "corr-1", "idem-1", "inventory-service", "NONE",
                Map.of("totalAmount", "450.50", "items", List.of(Map.of("itemId", "inv-1", "quantity", 1)))
        );
        consumer.processPayment(env);

        ArgumentCaptor<Payment> cap = ArgumentCaptor.forClass(Payment.class);
        Mockito.verify(repo).save(cap.capture());
        assertEquals("COMPLETED", cap.getValue().getStatus());
        assertEquals("MOCK_PAYMENT_GATEWAY", cap.getValue().getPaymentGateway());
        Mockito.verify(kafka).send(eq(SagaTopics.PAYMENTS_COMPLETED), eq("ord-1"), any());

        Mockito.when(repo.findByOrderId("ord-1")).thenReturn(Optional.of(cap.getValue()));
        consumer.processPayment(env);
        Mockito.verifyNoMoreInteractions(kafka);
    }

    @Test
    @SuppressWarnings("unchecked")
    void emitsPaymentFailedForCompensationOnDecline() {
        PaymentRepository repo = Mockito.mock(PaymentRepository.class);
        KafkaTemplate<String, Object> kafka = Mockito.mock(KafkaTemplate.class);
        PaymentConsumer consumer = new PaymentConsumer(repo, kafka, new MockPaymentGatewayClient());

        Mockito.when(repo.findByOrderId("ord-fail")).thenReturn(Optional.empty());
        EventEnvelope env = EventEnvelope.create(
                "InventoryReserved", "ord-fail", "corr-f", "idem-f", "inventory-service", "PAYMENT_FAIL",
                Map.of("totalAmount", "1200.00", "items", List.of(Map.of("itemId", "inv-laptop", "quantity", 1)))
        );
        consumer.processPayment(env);

        ArgumentCaptor<Payment> cap = ArgumentCaptor.forClass(Payment.class);
        Mockito.verify(repo).save(cap.capture());
        assertEquals("FAILED", cap.getValue().getStatus());
        Mockito.verify(kafka).send(eq(SagaTopics.PAYMENTS_FAILED), eq("ord-fail"), any());
    }
}
