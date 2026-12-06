package com.shreeharsha.orderservice;

import com.shreeharsha.nexuscommon.kafka.KafkaReliabilityConfig;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.client.RestClient;

@SpringBootApplication
@EnableScheduling
public class OrderServiceApplication {
    public static void main(String[] args) {
        SpringApplication.run(OrderServiceApplication.class, args);
    }

    @Bean
    public RestClient inventoryRestClient() {
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(1500);
        rf.setReadTimeout(2500);
        return RestClient.builder().requestFactory(rf).build();
    }

    @Bean
    public DefaultErrorHandler orderKafkaErrorHandler(KafkaTemplate<String, Object> kafkaTemplate) {
        return KafkaReliabilityConfig.createDltErrorHandler(kafkaTemplate);
    }
}
