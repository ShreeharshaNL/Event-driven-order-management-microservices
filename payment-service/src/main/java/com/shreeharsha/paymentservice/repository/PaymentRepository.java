package com.shreeharsha.paymentservice.repository;

import com.shreeharsha.paymentservice.model.Payment;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentRepository extends JpaRepository<Payment, String> {
}
