package com.shreeharsha.paymentservice.kafka;

import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import com.shreeharsha.nexuscommon.kafka.KafkaReliabilityConfig;
import com.shreeharsha.paymentservice.model.Payment;
import com.shreeharsha.paymentservice.repository.PaymentRepository;
import com.shreeharsha.paymentservice.service.MockPaymentGatewayClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

@Service
public class PaymentConsumer {
    private static final Logger log = LoggerFactory.getLogger(PaymentConsumer.class);
    private final PaymentRepository paymentRepository;
    private final KafkaTemplate<String, Object> kafkaTemplate;
    private final MockPaymentGatewayClient gatewayClient;

    public PaymentConsumer(
            PaymentRepository paymentRepository,
            KafkaTemplate<String, Object> kafkaTemplate,
            MockPaymentGatewayClient gatewayClient
    ) {
        this.paymentRepository = paymentRepository;
        this.kafkaTemplate = kafkaTemplate;
        this.gatewayClient = gatewayClient;
    }

    @Bean
    public DefaultErrorHandler paymentErrorHandler(KafkaTemplate<String, Object> kt) {
        return KafkaReliabilityConfig.createDltErrorHandler(kt);
    }

    @KafkaListener(topics = SagaTopics.INVENTORY_RESERVED, groupId = "payment-service-group")
    @Transactional
    public void processPayment(EventEnvelope envelope) {
        if (envelope == null || envelope.getAggregateId() == null) return;
        String orderId = envelope.getAggregateId();
        if (paymentRepository.findByOrderId(orderId).isPresent()) {
            log.warn("Duplicate payment attempt ignored idempotently for order {}", orderId);
            return;
        }

        Object amtRaw = envelope.getPayload().get("totalAmount");
        BigDecimal amount = amtRaw != null ? new BigDecimal(String.valueOf(amtRaw)) : BigDecimal.ZERO;
        MockPaymentGatewayClient.GatewayAuthorizationResult auth =
                gatewayClient.authorize(orderId, amount, envelope.getFailureMode());

        Payment payment = new Payment(
                orderId,
                amount,
                auth.gatewayName(),
                auth.approved() ? "COMPLETED" : "FAILED",
                auth.transactionId(),
                envelope.getCorrelationId(),
                auth.approved() ? null : auth.reason()
        );
        paymentRepository.save(payment);

        Map<String, Object> outPayload = new HashMap<>(envelope.getPayload());
        outPayload.put("paymentGateway", auth.gatewayName());
        outPayload.put("transactionId", auth.transactionId());

        if (auth.approved()) {
            EventEnvelope completed = EventEnvelope.create(
                    "PaymentCompleted", orderId, envelope.getCorrelationId(),
                    envelope.getIdempotencyKey(), "payment-service", "NONE", outPayload
            );
            kafkaTemplate.send(SagaTopics.PAYMENTS_COMPLETED, orderId, completed);
        } else {
            outPayload.put("reason", auth.reason());
            EventEnvelope failed = EventEnvelope.create(
                    "PaymentFailed", orderId, envelope.getCorrelationId(),
                    envelope.getIdempotencyKey(), "payment-service", "NONE", outPayload
            );
            kafkaTemplate.send(SagaTopics.PAYMENTS_FAILED, orderId, failed);
        }
    }
}
