package com.shreeharsha.orderservice.repository;

import com.shreeharsha.orderservice.model.OrderProcessedEvent;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OrderProcessedEventRepository extends JpaRepository<OrderProcessedEvent, String> {
}
