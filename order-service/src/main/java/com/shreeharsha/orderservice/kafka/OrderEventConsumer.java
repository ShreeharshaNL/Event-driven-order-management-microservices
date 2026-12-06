package com.shreeharsha.orderservice.kafka;

import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import com.shreeharsha.nexuscommon.state.OrderStatus;
import com.shreeharsha.orderservice.model.Order;
import com.shreeharsha.orderservice.model.OrderProcessedEvent;
import com.shreeharsha.orderservice.model.SagaTraceEvent;
import com.shreeharsha.orderservice.repository.OrderProcessedEventRepository;
import com.shreeharsha.orderservice.repository.OrderRepository;
import com.shreeharsha.orderservice.repository.SagaTraceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderEventConsumer {
    private static final Logger log = LoggerFactory.getLogger(OrderEventConsumer.class);
    private final OrderRepository orderRepository;
    private final OrderProcessedEventRepository processedRepo;
    private final SagaTraceRepository traceRepo;

    public OrderEventConsumer(
            OrderRepository orderRepository,
            OrderProcessedEventRepository processedRepo,
            SagaTraceRepository traceRepo
    ) {
        this.orderRepository = orderRepository;
        this.processedRepo = processedRepo;
        this.traceRepo = traceRepo;
    }

    @KafkaListener(topics = SagaTopics.INVENTORY_RESERVED, groupId = "order-service-group")
    @Transactional
    public void handleInventoryReserved(EventEnvelope envelope) {
        applyTransition(envelope, OrderStatus.INVENTORY_RESERVED, "ORDER_INVENTORY_RESERVED", false);
    }

    @KafkaListener(topics = SagaTopics.INVENTORY_FAILED, groupId = "order-service-group")
    @Transactional
    public void handleInventoryFailed(EventEnvelope envelope) {
        applyTransition(envelope, OrderStatus.INVENTORY_FAILED, "ORDER_INVENTORY_FAILED", false);
    }

    @KafkaListener(topics = SagaTopics.PAYMENTS_COMPLETED, groupId = "order-service-group")
    @Transactional
    public void handlePaymentCompleted(EventEnvelope envelope) {
        long t0 = System.nanoTime();
        String dedupKey = "ORDER_SVC:" + envelope.getEventId();
        if (processedRepo.existsById(dedupKey)) return;

        Order order = orderRepository.findById(envelope.getAggregateId()).orElse(null);
        if (order == null) return;

        if (order.getStatus().canTransitionTo(OrderStatus.PAYMENT_COMPLETED)) {
            order.transitionTo(OrderStatus.PAYMENT_COMPLETED);
        }
        if (order.getStatus().canTransitionTo(OrderStatus.COMPLETED)) {
            order.transitionTo(OrderStatus.COMPLETED);
        }
        orderRepository.save(order);
        processedRepo.save(new OrderProcessedEvent(dedupKey, envelope.getEventType(), order.getId()));
        traceRepo.save(new SagaTraceEvent(
                order.getId(), envelope.getCorrelationId(), "ORDER_COMPLETED", "order-service",
                "COMPLETED", Math.max(1L, (System.nanoTime() - t0) / 1_000_000L), envelope.getAttempt(), false,
                "Order transitioned via state machine to COMPLETED"
        ));
    }

    @KafkaListener(topics = SagaTopics.PAYMENTS_FAILED, groupId = "order-service-group")
    @Transactional
    public void handlePaymentFailed(EventEnvelope envelope) {
        applyTransition(envelope, OrderStatus.PAYMENT_FAILED, "ORDER_PAYMENT_FAILED", false);
    }

    @KafkaListener(topics = SagaTopics.INVENTORY_COMPENSATED, groupId = "order-service-group")
    @Transactional
    public void handleInventoryCompensated(EventEnvelope envelope) {
        String dedupKey = "ORDER_SVC:" + envelope.getEventId();
        if (processedRepo.existsById(dedupKey)) return;

        Order order = orderRepository.findById(envelope.getAggregateId()).orElse(null);
        if (order == null) return;
        order.setCompensationStatus("COMPENSATED");
        order.setFailureReason("Payment declined (MOCK_PAYMENT_GATEWAY); inventory released cleanly");
        if (order.getStatus().canTransitionTo(OrderStatus.CANCELLED)) {
            order.transitionTo(OrderStatus.CANCELLED);
        }
        orderRepository.save(order);
        processedRepo.save(new OrderProcessedEvent(dedupKey, envelope.getEventType(), order.getId()));
        traceRepo.save(new SagaTraceEvent(
                order.getId(), envelope.getCorrelationId(), "ORDER_COMPENSATION_FINALIZED", "order-service",
                "CANCELLED", 1L, envelope.getAttempt(), true,
                "Saga compensated after payment failure -> order CANCELLED"
        ));
    }

    private void applyTransition(EventEnvelope envelope, OrderStatus target, String stepName, boolean comp) {
        if (envelope == null || envelope.getAggregateId() == null) return;
        String dedupKey = "ORDER_SVC:" + envelope.getEventId();
        if (processedRepo.existsById(dedupKey)) {
            log.info("Skipping duplicate order event {}", envelope.getEventId());
            return;
        }
        Order order = orderRepository.findById(envelope.getAggregateId()).orElse(null);
        if (order == null) return;

        if (!order.getStatus().canTransitionTo(target)) {
            log.warn("Rejected invalid transition {} -> {} for order {}", order.getStatus(), target, order.getId());
            processedRepo.save(new OrderProcessedEvent(dedupKey, envelope.getEventType(), order.getId()));
            return;
        }

        order.transitionTo(target);
        if (target == OrderStatus.INVENTORY_FAILED) {
            order.setFailureReason(String.valueOf(envelope.getPayload().getOrDefault("reason", "Insufficient inventory")));
        } else if (target == OrderStatus.PAYMENT_FAILED) {
            order.setFailureReason(String.valueOf(envelope.getPayload().getOrDefault("reason", "Mock payment declined")));
            order.setCompensationStatus("COMPENSATING");
        }
        orderRepository.save(order);
        processedRepo.save(new OrderProcessedEvent(dedupKey, envelope.getEventType(), order.getId()));
        traceRepo.save(new SagaTraceEvent(
                order.getId(), envelope.getCorrelationId(), stepName, "order-service",
                target.name(), 1L, envelope.getAttempt(), comp,
                "Order transitioned to " + target.name()
        ));
    }
}
