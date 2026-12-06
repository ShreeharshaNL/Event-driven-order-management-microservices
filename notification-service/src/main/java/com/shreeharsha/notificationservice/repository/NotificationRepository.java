package com.shreeharsha.notificationservice.repository;

import com.shreeharsha.notificationservice.model.Notification;
import org.springframework.data.jpa.repository.JpaRepository;

public interface NotificationRepository extends JpaRepository<Notification, String> {
    boolean existsByEventId(String eventId);
}
