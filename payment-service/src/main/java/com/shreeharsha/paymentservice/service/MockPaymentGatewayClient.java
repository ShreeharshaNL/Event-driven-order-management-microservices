package com.shreeharsha.paymentservice.service;

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.UUID;

@Service
public class MockPaymentGatewayClient {
    public record GatewayAuthorizationResult(boolean approved, String transactionId, String gatewayName, String reason) {}

    @CircuitBreaker(name = "mockPaymentGateway", fallbackMethod = "authorizeFallback")
    public GatewayAuthorizationResult authorize(String orderId, BigDecimal amount, String failureMode) {
        if ("GATEWAY_UNAVAILABLE".equalsIgnoreCase(failureMode)) {
            throw new IllegalStateException("Simulated mock payment gateway timeout/outage");
        }
        if ("PAYMENT_FAIL".equalsIgnoreCase(failureMode)) {
            return new GatewayAuthorizationResult(
                    false,
                    "MOCK-DECLINED-" + UUID.randomUUID().toString().substring(0, 8),
                    "MOCK_PAYMENT_GATEWAY",
                    "Simulated mock card decline (no real payment processed)"
            );
        }
        return new GatewayAuthorizationResult(
                true,
                "MOCK-TXN-" + UUID.randomUUID().toString().substring(0, 10),
                "MOCK_PAYMENT_GATEWAY",
                "Simulated authorization approved"
        );
    }

    public GatewayAuthorizationResult authorizeFallback(String orderId, BigDecimal amount, String failureMode, Throwable cause) {
        return new GatewayAuthorizationResult(
                false,
                "MOCK-CB-" + UUID.randomUUID().toString().substring(0, 8),
                "MOCK_PAYMENT_GATEWAY",
                "Mock payment circuit breaker fallback: " + cause.getMessage()
        );
    }
}
