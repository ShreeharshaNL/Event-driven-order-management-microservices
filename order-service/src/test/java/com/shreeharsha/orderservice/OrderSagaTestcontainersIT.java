package com.shreeharsha.orderservice;

import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import com.shreeharsha.nexuscommon.state.OrderStatus;
import com.shreeharsha.orderservice.dto.OrderRequest;
import com.shreeharsha.orderservice.kafka.OutboxRelayScheduler;
import com.shreeharsha.orderservice.model.Order;
import com.shreeharsha.orderservice.model.OutboxEvent;
import com.shreeharsha.orderservice.repository.OrderRepository;
import com.shreeharsha.orderservice.repository.OutboxEventRepository;
import com.shreeharsha.orderservice.service.CatalogPriceClient;
import com.shreeharsha.orderservice.service.OrderService;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.serializer.JsonDeserializer;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.KafkaContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Testcontainers(disabledWithoutDocker = true)
public class OrderSagaTestcontainersIT {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg16").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("order_it_db")
            .withUsername("postgres")
            .withPassword("password");

    @Container
    static KafkaContainer kafka = new KafkaContainer(DockerImageName.parse("confluentinc/cp-kafka:7.5.0"));

    @DynamicPropertySource
    static void registerProps(DynamicPropertyRegistry reg) {
        reg.add("spring.datasource.url", postgres::getJdbcUrl);
        reg.add("spring.datasource.username", postgres::getUsername);
        reg.add("spring.datasource.password", postgres::getPassword);
        reg.add("spring.jpa.hibernate.ddl-auto", () -> "create-drop");
        reg.add("spring.kafka.bootstrap-servers", kafka::getBootstrapServers);
        reg.add("spring.kafka.consumer.auto-offset-reset", () -> "earliest");
        reg.add("nexus.outbox.scheduler.enabled", () -> "false");
    }

    @Autowired
    private OrderService orderService;
    @Autowired
    private OutboxRelayScheduler outboxRelay;
    @Autowired
    private OrderRepository orderRepository;
    @Autowired
    private OutboxEventRepository outboxRepo;
    @Autowired
    private KafkaTemplate<String, Object> kafkaTemplate;

    @MockBean
    private CatalogPriceClient catalogPriceClient;

    private Order awaitStatus(String orderId, OrderStatus target) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 15_000;
        Order current = orderRepository.findById(orderId).orElseThrow();
        while (current.getStatus() != target && System.currentTimeMillis() < deadline) {
            Thread.sleep(150);
            current = orderRepository.findById(orderId).orElseThrow();
        }
        assertEquals(target, current.getStatus(), "Order " + orderId + " did not reach " + target);
        return current;
    }

    @Test
    void publishesOutboxToRealKafkaAndDrivesHappyAndCompensationSagas() throws Exception {
        Mockito.when(catalogPriceClient.lookupUnitPrice("inv-server")).thenReturn(new BigDecimal("2400.00"));

        // 1. Happy path through PostgreSQL Outbox -> Real Kafka -> Listener state transitions
        OrderRequest req = new OrderRequest();
        req.setShippingAddress("Mumbai Warehouse");
        OrderRequest.OrderItemDto dto = new OrderRequest.OrderItemDto();
        dto.setItemId("inv-server");
        dto.setQuantity(2);
        req.setItems(List.of(dto));

        OrderService.OrderCreationResult res = orderService.createOrder(
                req, "usr-tc-1", "tc-idem-" + UUID.randomUUID(), "corr-tc-1"
        );
        String orderId = res.order().getId();
        assertEquals(new BigDecimal("4800.00"), res.order().getTotalAmount());

        assertTrue(outboxRelay.relayPending(true) >= 1);
        OutboxEvent outbox = outboxRepo.findAll().stream()
                .filter(e -> orderId.equals(e.getAggregateId())).findFirst().orElseThrow();
        assertEquals("PUBLISHED", outbox.getStatus());

        try (KafkaConsumer<String, EventEnvelope> consumer = new KafkaConsumer<>(Map.of(
                ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, kafka.getBootstrapServers(),
                ConsumerConfig.GROUP_ID_CONFIG, "tc-verifier-" + UUID.randomUUID(),
                ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest",
                ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class,
                ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, JsonDeserializer.class,
                JsonDeserializer.TRUSTED_PACKAGES, "*",
                JsonDeserializer.VALUE_DEFAULT_TYPE, EventEnvelope.class.getName()
        ))) {
            consumer.subscribe(List.of(SagaTopics.ORDERS_CREATED));
            ConsumerRecords<String, EventEnvelope> records = consumer.poll(Duration.ofSeconds(10));
            assertFalse(records.isEmpty(), "Expected OrderCreated event in real Kafka broker");
        }

        // Causal choreography sequence: wait for INVENTORY_RESERVED before PAYMENTS_COMPLETED
        kafkaTemplate.send(SagaTopics.INVENTORY_RESERVED, orderId, EventEnvelope.create(
                "InventoryReserved", orderId, "corr-tc-1", res.order().getIdempotencyKey(),
                "inventory-service", "NONE", Map.of("orderId", orderId)
        )).get();
        awaitStatus(orderId, OrderStatus.INVENTORY_RESERVED);

        kafkaTemplate.send(SagaTopics.PAYMENTS_COMPLETED, orderId, EventEnvelope.create(
                "PaymentCompleted", orderId, "corr-tc-1", res.order().getIdempotencyKey(),
                "payment-service", "NONE", Map.of("orderId", orderId)
        )).get();
        awaitStatus(orderId, OrderStatus.COMPLETED);

        // 2. Compensation path: PAYMENT_FAILED -> INVENTORY_COMPENSATED -> CANCELLED
        OrderService.OrderCreationResult compRes = orderService.createOrder(
                req, "usr-tc-2", "tc-comp-" + UUID.randomUUID(), "corr-tc-2"
        );
        String compId = compRes.order().getId();
        outboxRelay.relayPending(true);
        kafkaTemplate.send(SagaTopics.INVENTORY_RESERVED, compId, EventEnvelope.create(
                "InventoryReserved", compId, "corr-tc-2", compRes.order().getIdempotencyKey(),
                "inventory-service", "NONE", Map.of("orderId", compId)
        )).get();
        awaitStatus(compId, OrderStatus.INVENTORY_RESERVED);

        kafkaTemplate.send(SagaTopics.PAYMENTS_FAILED, compId, EventEnvelope.create(
                "PaymentFailed", compId, "corr-tc-2", compRes.order().getIdempotencyKey(),
                "payment-service", "NONE", Map.of("orderId", compId, "reason", "Mock card declined")
        )).get();
        awaitStatus(compId, OrderStatus.PAYMENT_FAILED);

        kafkaTemplate.send(SagaTopics.INVENTORY_COMPENSATED, compId, EventEnvelope.create(
                "InventoryCompensated", compId, "corr-tc-2", compRes.order().getIdempotencyKey(),
                "inventory-service", "NONE", Map.of("orderId", compId)
        )).get();
        Order compFinal = awaitStatus(compId, OrderStatus.CANCELLED);
        assertEquals("COMPENSATED", compFinal.getCompensationStatus());

        // 3. Reproducible Benchmark: 20 orders persisted atomically to PostgreSQL + relayed to Kafka
        List<Long> createLatMs = new ArrayList<>();
        long tBatch0 = System.nanoTime();
        for (int i = 0; i < 20; i++) {
            long t0 = System.nanoTime();
            orderService.createOrder(req, "usr-bench", "bench-" + i + "-" + UUID.randomUUID(), "corr-b-" + i);
            createLatMs.add((System.nanoTime() - t0) / 1_000_000L);
        }
        long tRelay0 = System.nanoTime();
        int totalRelayed = outboxRelay.relayPending(true);
        long totalMs = (System.nanoTime() - tBatch0) / 1_000_000L;
        Collections.sort(createLatMs);
        long p50 = createLatMs.get(createLatMs.size() / 2);
        long p95 = createLatMs.get((int) Math.floor(createLatMs.size() * 0.95));
        System.out.printf("NEXUS_TC_BENCHMARK orders=20 relayed=%d create_p50_ms=%d create_p95_ms=%d relay_ms=%d total_ms=%d%n",
                totalRelayed, p50, p95, (System.nanoTime() - tRelay0) / 1_000_000L, totalMs);
        assertEquals(20, totalRelayed);
    }
}
