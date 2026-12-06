package com.shreeharsha.orderservice;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shreeharsha.nexuscommon.state.OrderStatus;
import com.shreeharsha.orderservice.dto.OrderRequest;
import com.shreeharsha.orderservice.kafka.OutboxRelayScheduler;
import com.shreeharsha.orderservice.model.OutboxEvent;
import com.shreeharsha.orderservice.repository.*;
import com.shreeharsha.orderservice.service.CatalogPriceClient;
import com.shreeharsha.orderservice.service.OrderService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;

@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:order_test_db;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "nexus.outbox.scheduler.enabled=false",
        "spring.kafka.listener.auto-startup=false"
})
public class OrderServiceTest {
    @Autowired
    private OrderService orderService;
    @Autowired
    private OrderRepository orderRepository;
    @Autowired
    private OutboxEventRepository outboxRepo;
    @Autowired
    private IdempotencyRecordRepository idempRepo;
    @Autowired
    private OrderProcessedEventRepository processedRepo;
    @Autowired
    private SagaTraceRepository traceRepo;
    @Autowired
    private ObjectMapper objectMapper;

    @MockBean
    private CatalogPriceClient catalogPriceClient;
    @MockBean
    private KafkaTemplate<String, Object> kafkaTemplate;

    @BeforeEach
    void setup() {
        traceRepo.deleteAll();
        outboxRepo.deleteAll();
        idempRepo.deleteAll();
        processedRepo.deleteAll();
        orderRepository.deleteAll();
        Mockito.when(catalogPriceClient.lookupUnitPrice("inv-laptop")).thenReturn(new BigDecimal("1200.00"));
        Mockito.when(kafkaTemplate.send(anyString(), anyString(), any()))
                .thenReturn(CompletableFuture.completedFuture(null));
    }

    @Test
    void enforcesExplicitOrderStateMachineTransitions() {
        assertTrue(OrderStatus.CREATED.canTransitionTo(OrderStatus.INVENTORY_RESERVED));
        assertTrue(OrderStatus.INVENTORY_RESERVED.canTransitionTo(OrderStatus.PAYMENT_FAILED));
        assertTrue(OrderStatus.PAYMENT_FAILED.canTransitionTo(OrderStatus.CANCELLED));
        assertThrows(IllegalStateException.class,
                () -> OrderStatus.transitionOrThrow(OrderStatus.COMPLETED, OrderStatus.CREATED));
        assertThrows(IllegalStateException.class,
                () -> OrderStatus.transitionOrThrow(OrderStatus.INVENTORY_FAILED, OrderStatus.PAYMENT_COMPLETED));
    }

    @Test
    void createsOrderWithTransactionalOutboxAndIdempotencyProtection() {
        OrderRequest req = new OrderRequest();
        req.setShippingAddress("Bengaluru DC-1");
        OrderRequest.OrderItemDto dto = new OrderRequest.OrderItemDto();
        dto.setItemId("inv-laptop");
        dto.setQuantity(2);
        req.setItems(List.of(dto));

        OrderService.OrderCreationResult first = orderService.createOrder(req, "usr-auth-1", "key-100", "corr-100");
        assertFalse(first.idempotentReplay());
        assertEquals(OrderStatus.CREATED, first.order().getStatus());
        assertEquals(new BigDecimal("2400.00"), first.order().getTotalAmount());
        assertEquals(1, outboxRepo.count());
        assertEquals("PENDING", outboxRepo.findAll().get(0).getStatus());

        // Exact retry with same Idempotency-Key returns same order without new outbox event
        OrderService.OrderCreationResult replay = orderService.createOrder(req, "usr-auth-1", "key-100", "corr-100");
        assertTrue(replay.idempotentReplay());
        assertEquals(first.order().getId(), replay.order().getId());
        assertEquals(1, outboxRepo.count());

        // Reusing Idempotency-Key with altered payload returns 409 Conflict
        req.setShippingAddress("Mumbai Warehouse");
        assertThrows(ResponseStatusException.class,
                () -> orderService.createOrder(req, "usr-auth-1", "key-100", "corr-101"));
    }

    @Test
    void outboxCrashLeavesEventPendingUntilRecoveryRelay() {
        OrderRequest req = new OrderRequest();
        req.setShippingAddress("Hyderabad DC");
        req.setFailureMode("OUTBOX_CRASH");
        OrderRequest.OrderItemDto dto = new OrderRequest.OrderItemDto();
        dto.setItemId("inv-laptop");
        dto.setQuantity(1);
        req.setItems(List.of(dto));

        orderService.createOrder(req, "usr-crash", "key-crash-1", "corr-crash-1");

        OutboxRelayScheduler scheduler = new OutboxRelayScheduler(outboxRepo, traceRepo, kafkaTemplate, objectMapper);
        assertEquals(0, scheduler.relayPending(false));
        OutboxEvent pending = outboxRepo.findAll().get(0);
        assertEquals("PENDING", pending.getStatus());

        assertEquals(1, scheduler.relayPending(true));
        OutboxEvent recovered = outboxRepo.findById(pending.getId()).orElseThrow();
        assertEquals("PUBLISHED", recovered.getStatus());
    }
}
