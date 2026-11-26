package com.shreeharsha.notificationservice;

import com.shreeharsha.notificationservice.model.Notification;
import com.shreeharsha.notificationservice.repository.NotificationRepository;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import static org.junit.jupiter.api.Assertions.*;

public class NotificationServiceTest {
    @Test
    void testNotificationCreation() {
        NotificationRepository repo = Mockito.mock(NotificationRepository.class);
        Notification notif = new Notification("ord-1", "EMAIL", "Test", "Msg");
        Mockito.when(repo.save(Mockito.any())).thenReturn(notif);

        Notification saved = repo.save(notif);
        assertEquals("EMAIL", saved.getChannel());
        assertEquals("Test", saved.getTitle());
    }
}
