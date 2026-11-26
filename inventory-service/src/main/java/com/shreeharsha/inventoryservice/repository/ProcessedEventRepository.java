package com.shreeharsha.inventoryservice.repository;

import com.shreeharsha.inventoryservice.model.ProcessedEvent;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProcessedEventRepository extends JpaRepository<ProcessedEvent, String> {
}
