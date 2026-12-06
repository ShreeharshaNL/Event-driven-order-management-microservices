package com.shreeharsha.inventoryservice;

import com.shreeharsha.inventoryservice.kafka.InventoryConsumer;
import com.shreeharsha.inventoryservice.model.InventoryItem;
import com.shreeharsha.inventoryservice.repository.DeadLetterRepository;
import com.shreeharsha.inventoryservice.repository.InventoryRepository;
import com.shreeharsha.inventoryservice.repository.ProcessedEventRepository;
import com.shreeharsha.inventoryservice.service.InventoryReservationService;
import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.test.context.TestPropertySource;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:inv_test_db;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.kafka.listener.auto-startup=false"
})
public class InventoryServiceTest {
    @Autowired
    private InventoryRepository inventoryRepo;
    @Autowired
    private ProcessedEventRepository processedRepo;
    @Autowired
    private InventoryReservationService reservationService;
    @Autowired
    private DeadLetterRepository dlqRepo;

    @MockBean
    private KafkaTemplate<String, Object> kafkaTemplate;

    @BeforeEach
    void setup() {
        dlqRepo.deleteAll();
        processedRepo.deleteAll();
        inventoryRepo.deleteAll();
        inventoryRepo.save(new InventoryItem("inv-1", "H100 GPU Node", "GPU-H100", new BigDecimal("31500.00"), 5));
        inventoryRepo.save(new InventoryItem("inv-2", "24-Port Switch", "SW-24", new BigDecimal("480.00"), 1));
    }

    @Test
    void preventsOversellingUnder20ConcurrentReservations() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(10);
        CountDownLatch startGate = new CountDownLatch(1);
        AtomicInteger reserved = new AtomicInteger();
        AtomicInteger rejected = new AtomicInteger();

        List<Future<?>> futures = new java.util.ArrayList<>();
        for (int i = 0; i < 20; i++) {
            final int idx = i;
            futures.add(pool.submit(() -> {
                startGate.await();
                try {
                    boolean ok = reservationService.tryReserveAtomic(
                            "evt-conc-" + idx,
                            "OrderCreated",
                            "ord-conc-" + idx,
                            List.of(Map.of("itemId", "inv-1", "quantity", 1))
                    );
                    if (ok) reserved.incrementAndGet();
                } catch (InventoryReservationService.OutOfStockException e) {
                    rejected.incrementAndGet();
                }
                return null;
            }));
        }
        startGate.countDown();
        for (Future<?> f : futures) f.get(10, TimeUnit.SECONDS);
        pool.shutdown();

        InventoryItem item = inventoryRepo.findById("inv-1").orElseThrow();
        assertEquals(5, reserved.get());
        assertEquals(15, rejected.get());
        assertEquals(0, item.getAvailableStock());
        assertEquals(5, item.getReservedStock());
    }

    @Test
    void rollsBackMultiItemOrderAtomicallyWhenSecondItemOutOfStock() {
        InventoryConsumer consumer = new InventoryConsumer(reservationService, dlqRepo, kafkaTemplate, new com.fasterxml.jackson.databind.ObjectMapper());
        EventEnvelope env = EventEnvelope.create(
                "OrderCreated", "ord-multi", "corr-m", "idem-m", "order-service", "NONE",
                Map.of("items", List.of(
                        Map.of("itemId", "inv-1", "quantity", 2),
                        Map.of("itemId", "inv-2", "quantity", 5) // inv-2 only has 1
                ))
        );
        consumer.handleOrderCreated(env);

        // inv-1 MUST remain at 5 (rollback prevented partial deduction)
        assertEquals(5, inventoryRepo.findById("inv-1").orElseThrow().getAvailableStock());
        verify(kafkaTemplate).send(eq(SagaTopics.INVENTORY_FAILED), eq("ord-multi"), any());
    }

    @Test
    void compensatesReservedStockOnPaymentFailedAndDeduplicatesDuplicates() {
        InventoryConsumer consumer = new InventoryConsumer(reservationService, dlqRepo, kafkaTemplate, new com.fasterxml.jackson.databind.ObjectMapper());
        EventEnvelope orderEvt = EventEnvelope.create(
                "OrderCreated", "ord-comp-1", "corr-c", "idem-c", "order-service", "NONE",
                Map.of("items", List.of(Map.of("itemId", "inv-1", "quantity", 3)))
        );

        // Deliver exact duplicate twice
        consumer.handleOrderCreated(orderEvt);
        consumer.handleOrderCreated(orderEvt);

        InventoryItem afterReserve = inventoryRepo.findById("inv-1").orElseThrow();
        assertEquals(2, afterReserve.getAvailableStock());
        assertEquals(3, afterReserve.getReservedStock());
        verify(kafkaTemplate, times(1)).send(eq(SagaTopics.INVENTORY_RESERVED), eq("ord-comp-1"), any());

        EventEnvelope payFailEvt = EventEnvelope.create(
                "PaymentFailed", "ord-comp-1", "corr-c", "idem-c", "payment-service", "NONE",
                Map.of("items", List.of(Map.of("itemId", "inv-1", "quantity", 3)), "reason", "Declined")
        );
        consumer.handlePaymentFailedCompensation(payFailEvt);

        InventoryItem afterComp = inventoryRepo.findById("inv-1").orElseThrow();
        assertEquals(5, afterComp.getAvailableStock());
        assertEquals(0, afterComp.getReservedStock());
        verify(kafkaTemplate).send(eq(SagaTopics.INVENTORY_COMPENSATED), eq("ord-comp-1"), any());
    }
}
