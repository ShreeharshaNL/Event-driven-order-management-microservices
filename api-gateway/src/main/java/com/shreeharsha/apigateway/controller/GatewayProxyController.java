package com.shreeharsha.apigateway.controller;

import com.shreeharsha.nexuscommon.security.JwtTokenService;
import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import io.jsonwebtoken.Claims;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.Deque;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;

@RestController
public class GatewayProxyController {
    private final RestClient restClient;
    private final JwtTokenService jwt;
    private final String orderServiceUrl;
    private final String inventoryServiceUrl;
    private final Map<String, Deque<Long>> rateBuckets = new ConcurrentHashMap<>();

    public GatewayProxyController(
            RestClient restClient,
            JwtTokenService jwt,
            @Value("${nexus.order-service.url}") String orderServiceUrl,
            @Value("${nexus.inventory-service.url}") String inventoryServiceUrl
    ) {
        this.restClient = restClient;
        this.jwt = jwt;
        this.orderServiceUrl = orderServiceUrl;
        this.inventoryServiceUrl = inventoryServiceUrl;
    }

    private Claims requireAuth(String authHeader) {
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            throw new SecurityException("Authentication required");
        }
        return jwt.verifyToken(authHeader.substring(7));
    }

    private boolean allowRequest(String key) {
        long now = System.currentTimeMillis();
        long cutoff = now - 60_000L;
        Deque<Long> q = rateBuckets.computeIfAbsent(key, k -> new ConcurrentLinkedDeque<>());
        synchronized (q) {
            while (!q.isEmpty() && q.peekFirst() < cutoff) q.pollFirst();
            if (q.size() >= 60) return false;
            q.addLast(now);
            return true;
        }
    }

    @GetMapping("/api/inventory")
    @CircuitBreaker(name = "downstreamService", fallbackMethod = "downstreamFallback")
    public ResponseEntity<String> proxyInventory() {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(restClient.get().uri(inventoryServiceUrl + "/api/inventory").retrieve().body(String.class));
    }

    @RequestMapping(value = "/api/orders/**", method = {RequestMethod.GET, RequestMethod.POST})
    @CircuitBreaker(name = "downstreamService", fallbackMethod = "orderFallback")
    public ResponseEntity<String> proxyOrders(
            HttpServletRequest request,
            @RequestHeader(value = "Authorization", required = false) String authHeader,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-Correlation-Id", required = false) String correlationId,
            @RequestBody(required = false) String body
    ) {
        String userId = null;
        String role = "ANON";
        boolean isWrite = !"GET".equalsIgnoreCase(request.getMethod());
        if (isWrite) {
            try {
                Claims c = requireAuth(authHeader);
                userId = c.getSubject();
                role = String.valueOf(c.get("role"));
            } catch (Exception e) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":\"Valid Bearer JWT token required\"}");
            }
        } else if (authHeader != null && authHeader.startsWith("Bearer ")) {
            try {
                Claims c = jwt.verifyToken(authHeader.substring(7));
                userId = c.getSubject();
                role = String.valueOf(c.get("role"));
            } catch (Exception ignored) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":\"Invalid Bearer token\"}");
            }
        }

        if (!allowRequest(userId != null ? userId : request.getRemoteAddr())) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body("{\"error\":\"Rate limit exceeded (60 req/min)\"}");
        }

        String cid = (correlationId != null && !correlationId.isBlank()) ? correlationId : "corr-" + UUID.randomUUID();
        String query = request.getQueryString() != null ? "?" + request.getQueryString() : "";
        String target = orderServiceUrl + request.getRequestURI() + query;

        try {
            RestClient.RequestBodySpec spec = restClient.method(HttpMethod.valueOf(request.getMethod()))
                    .uri(target)
                    .header("X-Correlation-Id", cid)
                    .header("X-Authenticated-Role", role);
            if (userId != null) spec.header("X-Authenticated-User-Id", userId);
            if (idempotencyKey != null) spec.header("Idempotency-Key", idempotencyKey);
            if (body != null && isWrite) spec.contentType(MediaType.APPLICATION_JSON).body(body);

            ResponseEntity<String> downstream = spec.retrieve().toEntity(String.class);
            return ResponseEntity.status(downstream.getStatusCode())
                    .header("X-Correlation-Id", cid)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(downstream.getBody());
        } catch (RestClientResponseException ex) {
            return ResponseEntity.status(ex.getStatusCode())
                    .header("X-Correlation-Id", cid)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(ex.getResponseBodyAsString());
        }
    }

    public ResponseEntity<String> downstreamFallback(Throwable t) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .contentType(MediaType.APPLICATION_JSON)
                .body("{\"error\":\"Inventory circuit breaker open\",\"cause\":\"" + t.getClass().getSimpleName() + "\"}");
    }

    public ResponseEntity<String> orderFallback(HttpServletRequest req, String a, String b, String c, String d, Throwable t) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .contentType(MediaType.APPLICATION_JSON)
                .body("{\"error\":\"Order service circuit breaker open or timeout\",\"cause\":\"" + t.getClass().getSimpleName() + "\"}");
    }
}
