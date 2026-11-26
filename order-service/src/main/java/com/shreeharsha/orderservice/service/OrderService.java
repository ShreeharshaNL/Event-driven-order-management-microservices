package com.shreeharsha.orderservice.service;

import com.shreeharsha.orderservice.dto.OrderRequest;
import com.shreeharsha.orderservice.events.OrderCreatedEvent;
import com.shreeharsha.orderservice.kafka.OrderProducer;
import com.shreeharsha.orderservice.model.Order;
import com.shreeharsha.orderservice.model.OrderItem;
import com.shreeharsha.orderservice.model.OrderStatus;
import com.shreeharsha.orderservice.repository.OrderRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class OrderService {
    private final OrderRepository orderRepository;
    private final OrderProducer orderProducer;

    public OrderService(OrderRepository orderRepository, OrderProducer orderProducer) {
        this.orderRepository = orderRepository;
        this.orderProducer = orderProducer;
    }

    @Transactional
    public Order createOrder(OrderRequest request) {
        Order order = new Order();
        order.setUserId(request.getUserId());
        order.setShippingAddress(request.getShippingAddress());
        order.setStatus(OrderStatus.CREATED);

        BigDecimal total = BigDecimal.ZERO;
        List<OrderItem> items = new java.util.ArrayList<>();
        for (OrderRequest.OrderItemDto dto : request.getItems()) {
            OrderItem item = new OrderItem();
            item.setItemId(dto.getItemId());
            item.setQuantity(dto.getQuantity());
            item.setUnitPrice(dto.getUnitPrice());
            item.setOrder(order);
            items.add(item);
            total = total.add(dto.getUnitPrice().multiply(BigDecimal.valueOf(dto.getQuantity())));
        }
        order.setTotalAmount(total);
        order.setItems(items);

        Order saved = orderRepository.save(order);

        List<OrderCreatedEvent.ItemDetail> eventItems = items.stream()
                .map(i -> new OrderCreatedEvent.ItemDetail(i.getItemId(), i.getQuantity()))
                .collect(Collectors.toList());

        OrderCreatedEvent event = new OrderCreatedEvent(
                saved.getId(),
                saved.getUserId(),
                saved.getTotalAmount(),
                UUID.randomUUID().toString(),
                eventItems
        );
        orderProducer.publishOrderCreated(event);
        return saved;
    }

    public List<Order> getAllOrders() {
        return orderRepository.findAll();
    }

    public Order getOrderById(String id) {
        return orderRepository.findById(id).orElseThrow(() -> new RuntimeException("Order not found: " + id));
    }
}
