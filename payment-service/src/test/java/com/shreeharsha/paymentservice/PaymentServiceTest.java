package com.shreeharsha.paymentservice;

import com.shreeharsha.paymentservice.model.Payment;
import com.shreeharsha.paymentservice.repository.PaymentRepository;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.*;

public class PaymentServiceTest {
    @Test
    void testPaymentRecordCreation() {
        PaymentRepository repo = Mockito.mock(PaymentRepository.class);
        Payment p = new Payment("ord-1", new BigDecimal("100.00"), "UPI", "COMPLETED", "TXN-999");
        Mockito.when(repo.save(Mockito.any())).thenReturn(p);

        Payment saved = repo.save(p);
        assertEquals("COMPLETED", saved.getStatus());
        assertEquals("TXN-999", saved.getTransactionId());
    }
}
