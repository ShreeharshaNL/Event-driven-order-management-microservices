package com.shreeharsha.inventoryservice.repository;

import com.shreeharsha.inventoryservice.model.DeadLetterRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface DeadLetterRepository extends JpaRepository<DeadLetterRecord, String> {
    List<DeadLetterRecord> findTop20ByOrderByCreatedAtDesc();
    long countByStatus(String status);
}
