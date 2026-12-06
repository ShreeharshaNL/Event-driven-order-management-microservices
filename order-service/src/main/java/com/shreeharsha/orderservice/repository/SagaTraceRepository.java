package com.shreeharsha.orderservice.repository;

import com.shreeharsha.orderservice.model.SagaTraceEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface SagaTraceRepository extends JpaRepository<SagaTraceEvent, String> {
    List<SagaTraceEvent> findByOrderIdOrderByCreatedAtAsc(String orderId);
    long countByCompensationTrue();
}
