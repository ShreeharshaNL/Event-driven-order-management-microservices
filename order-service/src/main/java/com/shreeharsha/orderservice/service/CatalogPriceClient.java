package com.shreeharsha.orderservice.service;

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class CatalogPriceClient {
    private final RestClient restClient;
    private final String inventoryServiceUrl;
    private final Map<String, BigDecimal> priceCache = new ConcurrentHashMap<>();

    public CatalogPriceClient(
            RestClient inventoryRestClient,
            @Value("${nexus.inventory-service.url:http://localhost:8082}") String inventoryServiceUrl
    ) {
        this.restClient = inventoryRestClient;
        this.inventoryServiceUrl = inventoryServiceUrl;
    }

    @CircuitBreaker(name = "inventoryCatalog", fallbackMethod = "fallbackPrice")
    public BigDecimal lookupUnitPrice(String itemId) {
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> body = restClient.get()
                    .uri(inventoryServiceUrl + "/api/inventory/" + itemId)
                    .retrieve()
                    .body(Map.class);
            if (body == null || !body.containsKey("price")) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown catalog item: " + itemId);
            }
            BigDecimal price = new BigDecimal(String.valueOf(body.get("price")));
            priceCache.put(itemId, price);
            return price;
        } catch (HttpClientErrorException.NotFound nf) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown catalog item: " + itemId);
        }
    }

    public BigDecimal fallbackPrice(String itemId, Throwable cause) {
        if (cause instanceof ResponseStatusException rse && rse.getStatusCode().equals(HttpStatus.NOT_FOUND)) {
            throw rse;
        }
        BigDecimal cached = priceCache.get(itemId);
        if (cached != null) {
            return cached;
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Inventory catalog lookup unavailable (" + cause.getClass().getSimpleName() + ")");
    }
}
