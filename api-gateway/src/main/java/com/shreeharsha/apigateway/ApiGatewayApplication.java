package com.shreeharsha.apigateway;

import com.shreeharsha.nexuscommon.security.JwtTokenService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@SpringBootApplication
public class ApiGatewayApplication {
    public static void main(String[] args) {
        SpringApplication.run(ApiGatewayApplication.class, args);
    }

    @Bean
    public JwtTokenService jwtTokenService(@Value("${jwt.secret}") String secret) {
        return new JwtTokenService(secret, 86_400_000L);
    }

    @Bean
    public RestClient downstreamRestClient() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(1500);
        factory.setReadTimeout(4000);
        return RestClient.builder().requestFactory(factory).build();
    }
}
