package com.shreeharsha.paymentservice.kafka;

import com.shreeharsha.paymentservice.model.Payment;
import com.shreeharsha.paymentservice.repository.PaymentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;

@Service
public class PaymentConsumer {
    private static final Logger log = LoggerFactory.getLogger(PaymentConsumer.class);
    private final PaymentRepository paymentRepository;
    private final KafkaTemplate<String, Object> kafkaTemplate;

    public PaymentConsumer(PaymentRepository paymentRepository, KafkaTemplate<String, Object> kafkaTemplate) {
        this.paymentRepository = paymentRepository;
        this.kafkaTemplate = kafkaTemplate;
    }

    @KafkaListener(topics = "inventory.reserved", groupId = "payment-service-group")
    public void processPayment(Map<String, Object> payload) {
        String orderId = (String) payload.get("orderId");
        log.info("Processing payment transaction for order: {}", orderId);

        String txnId = "TXN-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        Payment payment = new Payment(orderId, new BigDecimal("199.99"), "CREDIT_CARD", "COMPLETED", txnId);
        paymentRepository.save(payment);

        kafkaTemplate.send("payments.completed", orderId, Map.of(
            "orderId", orderId,
            "transactionId", txnId,
            "status", "COMPLETED"
        ));
    }
}
