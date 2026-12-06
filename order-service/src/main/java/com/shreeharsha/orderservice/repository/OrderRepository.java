package com.shreeharsha.orderservice.repository;

import com.shreeharsha.nexuscommon.state.OrderStatus;
import com.shreeharsha.orderservice.model.Order;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface OrderRepository extends JpaRepository<Order, String> {
    List<Order> findByUserIdOrderByCreatedAtDesc(String userId);
    List<Order> findTop50ByOrderByCreatedAtDesc();
    long countByStatus(OrderStatus status);
}
