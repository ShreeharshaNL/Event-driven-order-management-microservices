package com.shreeharsha.orderservice.controller;

import com.shreeharsha.nexuscommon.state.OrderStatus;
import com.shreeharsha.orderservice.dto.OrderRequest;
import com.shreeharsha.orderservice.kafka.OutboxRelayScheduler;
import com.shreeharsha.orderservice.model.Order;
import com.shreeharsha.orderservice.model.SagaTraceEvent;
import com.shreeharsha.orderservice.repository.OrderRepository;
import com.shreeharsha.orderservice.repository.OutboxEventRepository;
import com.shreeharsha.orderservice.repository.SagaTraceRepository;
import com.shreeharsha.orderservice.service.OrderService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class OrderController {
    private final OrderService orderService;
    private final OutboxRelayScheduler outboxRelay;
    private final OrderRepository orderRepository;
    private final OutboxEventRepository outboxRepo;
    private final SagaTraceRepository traceRepo;

    public OrderController(
            OrderService orderService,
            OutboxRelayScheduler outboxRelay,
            OrderRepository orderRepository,
            OutboxEventRepository outboxRepo,
            SagaTraceRepository traceRepo
    ) {
        this.orderService = orderService;
        this.outboxRelay = outboxRelay;
        this.orderRepository = orderRepository;
        this.outboxRepo = outboxRepo;
        this.traceRepo = traceRepo;
    }

    @PostMapping("/orders")
    public ResponseEntity<Map<String, Object>> placeOrder(
            @Valid @RequestBody OrderRequest request,
            @RequestHeader(value = "X-Authenticated-User-Id", required = false) String userId,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-Correlation-Id", required = false) String correlationId
    ) {
        OrderService.OrderCreationResult result = orderService.createOrder(request, userId, idempotencyKey, correlationId);
        Order order = result.order();
        return ResponseEntity
                .status(result.idempotentReplay() ? HttpStatus.OK : HttpStatus.ACCEPTED)
                .body(Map.of(
                        "success", true,
                        "idempotentReplay", result.idempotentReplay(),
                        "order", order
                ));
    }

    @GetMapping("/orders")
    public ResponseEntity<Map<String, Object>> getAllOrders(
            @RequestHeader(value = "X-Authenticated-User-Id", required = false) String userId,
            @RequestHeader(value = "X-Authenticated-Role", required = false) String role
    ) {
        List<Order> list = orderService.listOrders(userId, role);
        return ResponseEntity.ok(Map.of("success", true, "orders", list));
    }

    @GetMapping("/orders/{id}")
    public ResponseEntity<Order> getOrder(@PathVariable String id) {
        return orderService.getOrderById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/orders/{id}/timeline")
    public ResponseEntity<Map<String, Object>> getOrderTimeline(@PathVariable String id) {
        if (!orderRepository.existsById(id)) {
            return ResponseEntity.notFound().build();
        }
        List<SagaTraceEvent> entries = orderService.getTimeline(id);
        return ResponseEntity.ok(Map.of("success", true, "entries", entries));
    }

    @PostMapping("/orders/outbox/relay")
    public ResponseEntity<Map<String, Object>> replayOutbox() {
        int published = outboxRelay.relayPending(true);
        return ResponseEntity.ok(Map.of("success", true, "relayedCount", published));
    }

    @GetMapping("/orders/observability/metrics")
    public ResponseEntity<Map<String, Object>> getObservabilityMetrics() {
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (OrderStatus s : OrderStatus.values()) {
            byStatus.put(s.name(), orderRepository.countByStatus(s));
        }
        return ResponseEntity.ok(Map.of(
                "totalOrders", orderRepository.count(),
                "ordersByStatus", byStatus,
                "outboxPending", outboxRepo.countByStatus("PENDING"),
                "outboxPublished", outboxRepo.countByStatus("PUBLISHED"),
                "outboxFailed", outboxRepo.countByStatus("FAILED"),
                "compensationsExecuted", traceRepo.countByCompensationTrue()
        ));
    }
}
