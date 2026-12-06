package com.shreeharsha.orderservice.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.nexuscommon.event.SagaTopics;
import com.shreeharsha.nexuscommon.state.OrderStatus;
import com.shreeharsha.orderservice.dto.OrderRequest;
import com.shreeharsha.orderservice.model.*;
import com.shreeharsha.orderservice.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

@Service
public class OrderService {
    private final OrderRepository orderRepository;
    private final OutboxEventRepository outboxEventRepository;
    private final IdempotencyRecordRepository idempotencyRepository;
    private final SagaTraceRepository sagaTraceRepository;
    private final CatalogPriceClient catalogPriceClient;
    private final ObjectMapper objectMapper;

    public record OrderCreationResult(Order order, boolean idempotentReplay) {}

    public OrderService(
            OrderRepository orderRepository,
            OutboxEventRepository outboxEventRepository,
            IdempotencyRecordRepository idempotencyRepository,
            SagaTraceRepository sagaTraceRepository,
            CatalogPriceClient catalogPriceClient,
            ObjectMapper objectMapper
    ) {
        this.orderRepository = orderRepository;
        this.outboxEventRepository = outboxEventRepository;
        this.idempotencyRepository = idempotencyRepository;
        this.sagaTraceRepository = sagaTraceRepository;
        this.catalogPriceClient = catalogPriceClient;
        this.objectMapper = objectMapper;
    }

    @Transactional
    public OrderCreationResult createOrder(
            OrderRequest request,
            String authenticatedUserId,
            String rawIdempotencyKey,
            String correlationId
    ) {
        if (authenticatedUserId == null || authenticatedUserId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authenticated user identity is required");
        }
        String idemKey = (rawIdempotencyKey != null && !rawIdempotencyKey.isBlank())
                ? rawIdempotencyKey.trim()
                : "idem-" + UUID.randomUUID();
        String corrId = (correlationId != null && !correlationId.isBlank())
                ? correlationId.trim()
                : "corr-" + UUID.randomUUID();

        String requestHash = hashRequest(authenticatedUserId, request);
        Optional<IdempotencyRecord> existing = idempotencyRepository.findByUserIdAndIdempotencyKey(authenticatedUserId, idemKey);
        if (existing.isPresent()) {
            if (!existing.get().getRequestHash().equals(requestHash)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Idempotency-Key already used with different payload");
            }
            Order existingOrder = orderRepository.findById(existing.get().getOrderId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
            return new OrderCreationResult(existingOrder, true);
        }

        long t0 = System.nanoTime();
        Order order = new Order();
        order.setUserId(authenticatedUserId);
        order.setShippingAddress(request.getShippingAddress().trim());
        order.setStatus(OrderStatus.CREATED);
        order.setCorrelationId(corrId);
        order.setIdempotencyKey(idemKey);
        String failureMode = request.getFailureMode() == null ? "NONE" : request.getFailureMode().trim().toUpperCase();
        order.setFailureMode(failureMode);

        BigDecimal total = BigDecimal.ZERO;
        List<OrderItem> entities = new ArrayList<>();
        List<Map<String, Object>> eventItems = new ArrayList<>();

        for (OrderRequest.OrderItemDto itemDto : request.getItems()) {
            BigDecimal serverUnitPrice = catalogPriceClient.lookupUnitPrice(itemDto.getItemId());
            OrderItem item = new OrderItem();
            item.setItemId(itemDto.getItemId());
            item.setQuantity(itemDto.getQuantity());
            item.setUnitPrice(serverUnitPrice);
            item.setOrder(order);
            entities.add(item);

            total = total.add(serverUnitPrice.multiply(BigDecimal.valueOf(itemDto.getQuantity())));
            eventItems.add(Map.of(
                    "itemId", itemDto.getItemId(),
                    "quantity", itemDto.getQuantity(),
                    "unitPrice", serverUnitPrice
            ));
        }

        order.setItems(entities);
        order.setTotalAmount(total);
        Order savedOrder = orderRepository.save(order);

        idempotencyRepository.save(new IdempotencyRecord(authenticatedUserId, idemKey, requestHash, savedOrder.getId()));

        EventEnvelope envelope = EventEnvelope.create(
                "OrderCreated",
                savedOrder.getId(),
                corrId,
                idemKey,
                "order-service",
                failureMode,
                Map.of(
                        "orderId", savedOrder.getId(),
                        "userId", authenticatedUserId,
                        "totalAmount", savedOrder.getTotalAmount(),
                        "shippingAddress", savedOrder.getShippingAddress(),
                        "items", eventItems
                )
        );

        OutboxEvent outbox = new OutboxEvent();
        outbox.setAggregateId(savedOrder.getId());
        outbox.setTopic(SagaTopics.ORDERS_CREATED);
        outbox.setEventType("OrderCreated");
        outbox.setCorrelationId(corrId);
        outbox.setIdempotencyKey(idemKey);
        outbox.setStatus("PENDING");
        try {
            outbox.setPayloadJson(objectMapper.writeValueAsString(envelope));
        } catch (Exception e) {
            throw new IllegalStateException("Failed to serialize outbox payload", e);
        }
        outboxEventRepository.save(outbox);

        long elapsedMs = Math.max(1L, (System.nanoTime() - t0) / 1_000_000L);
        sagaTraceRepository.save(new SagaTraceEvent(
                savedOrder.getId(),
                corrId,
                "ORDER_CREATED_OUTBOX",
                "order-service",
                "COMMITTED",
                elapsedMs,
                1,
                false,
                "Order + Outbox + Idempotency committed atomically (failureMode=" + failureMode + ")"
        ));

        return new OrderCreationResult(savedOrder, false);
    }

    private String hashRequest(String userId, OrderRequest req) {
        try {
            String canonical = userId + "|" + objectMapper.writeValueAsString(req);
            byte[] dig = MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(dig);
        } catch (Exception e) {
            throw new IllegalStateException("Failed hashing request", e);
        }
    }

    public List<Order> listOrders(String userId, String role) {
        if ("ROLE_ADMIN".equals(role) || "ROLE_DEMO".equals(role) || userId == null) {
            return orderRepository.findTop50ByOrderByCreatedAtDesc();
        }
        return orderRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    public Optional<Order> getOrderById(String id) {
        return orderRepository.findById(id);
    }

    public List<SagaTraceEvent> getTimeline(String orderId) {
        return sagaTraceRepository.findByOrderIdOrderByCreatedAtAsc(orderId);
    }
}
