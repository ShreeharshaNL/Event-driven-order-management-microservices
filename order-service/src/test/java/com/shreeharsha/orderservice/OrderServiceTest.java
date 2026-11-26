package com.shreeharsha.orderservice;

import com.shreeharsha.orderservice.dto.OrderRequest;
import com.shreeharsha.orderservice.kafka.OrderProducer;
import com.shreeharsha.orderservice.model.Order;
import com.shreeharsha.orderservice.model.OrderStatus;
import com.shreeharsha.orderservice.repository.OrderRepository;
import com.shreeharsha.orderservice.service.OrderService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;

public class OrderServiceTest {
    private OrderRepository orderRepository;
    private OrderProducer orderProducer;
    private OrderService orderService;

    @BeforeEach
    void setUp() {
        orderRepository = Mockito.mock(OrderRepository.class);
        orderProducer = Mockito.mock(OrderProducer.class);
        orderService = new OrderService(orderRepository, orderProducer);
    }

    @Test
    void testCreateOrderSuccess() {
        OrderRequest request = new OrderRequest();
        request.setUserId("user-1");
        request.setShippingAddress("Bangalore, India");

        OrderRequest.OrderItemDto item = new OrderRequest.OrderItemDto();
        item.setItemId("prod-1");
        item.setQuantity(2);
        item.setUnitPrice(new BigDecimal("1999.00"));
        request.setItems(List.of(item));

        Mockito.when(orderRepository.save(any(Order.class))).thenAnswer(i -> {
            Order o = i.getArgument(0);
            o.setId("mock-order-id-123");
            return o;
        });

        Order created = orderService.createOrder(request);

        assertNotNull(created);
        assertEquals("mock-order-id-123", created.getId());
        assertEquals(OrderStatus.CREATED, created.getStatus());
        assertEquals(new BigDecimal("3998.00"), created.getTotalAmount());
        Mockito.verify(orderProducer, Mockito.times(1)).publishOrderCreated(any());
    }
}
