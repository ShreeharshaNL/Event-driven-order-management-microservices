package com.shreeharsha.orderservice.repository;

import com.shreeharsha.orderservice.model.OutboxEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface OutboxEventRepository extends JpaRepository<OutboxEvent, String> {
    List<OutboxEvent> findTop20ByStatusOrderByCreatedAtAsc(String status);
    long countByStatus(String status);
}
