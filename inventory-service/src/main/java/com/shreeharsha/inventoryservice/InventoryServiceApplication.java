package com.shreeharsha.inventoryservice;

import com.shreeharsha.inventoryservice.model.InventoryItem;
import com.shreeharsha.inventoryservice.repository.InventoryRepository;
import com.shreeharsha.nexuscommon.kafka.KafkaReliabilityConfig;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DefaultErrorHandler;

import java.math.BigDecimal;
import java.util.List;

@SpringBootApplication
public class InventoryServiceApplication {
    public static void main(String[] args) {
        SpringApplication.run(InventoryServiceApplication.class, args);
    }

    @Bean
    public DefaultErrorHandler inventoryErrorHandler(KafkaTemplate<String, Object> kafkaTemplate) {
        return KafkaReliabilityConfig.createDltErrorHandler(kafkaTemplate);
    }

    @Bean
    public CommandLineRunner seedCatalog(InventoryRepository repo) {
        return args -> {
            if (repo.count() == 0) {
                repo.saveAll(List.of(
                        new InventoryItem("inv-laptop", "Developer Laptop (16-inch Pro)", "LAP-PRO-16", new BigDecimal("1200.00"), 18),
                        new InventoryItem("inv-server", "Rack Server Node (2U)", "SRV-NODE-2U", new BigDecimal("2400.00"), 12),
                        new InventoryItem("inv-monitor", "27-inch 4K Office Monitor", "MON-4K-27", new BigDecimal("350.00"), 30),
                        new InventoryItem("inv-switch", "24-Port Gigabit Network Switch", "NET-SW-24G", new BigDecimal("480.00"), 15),
                        new InventoryItem("inv-ups", "Backup Battery Unit (UPS 1500VA)", "PWR-UPS-1500", new BigDecimal("220.00"), 22)
                ));
            }
        };
    }
}
