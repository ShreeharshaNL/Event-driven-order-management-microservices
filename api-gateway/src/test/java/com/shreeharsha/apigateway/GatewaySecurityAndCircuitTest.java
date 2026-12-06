package com.shreeharsha.apigateway;

import com.shreeharsha.nexuscommon.security.JwtTokenService;
import io.jsonwebtoken.Claims;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
public class GatewaySecurityAndCircuitTest {
    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtTokenService jwtTokenService;

    @Test
    void rejectsUnauthenticatedOrderWritesAndTamperedTokens() throws Exception {
        mockMvc.perform(post("/api/orders")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"shippingAddress\":\"Bengaluru\",\"items\":[{\"itemId\":\"inv-laptop\",\"quantity\":1}]}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").exists());

        String valid = jwtTokenService.issueToken("usr-42", "u42@example.com", "Alex", "ROLE_USER");
        Claims claims = jwtTokenService.verifyToken(valid);
        assertEquals("usr-42", claims.getSubject());
        assertThrows(Exception.class, () -> jwtTokenService.verifyToken(valid + "tamper"));
    }

    @Test
    void issuesSignedJwtForRegisterAndDemoSession() throws Exception {
        mockMvc.perform(post("/api/auth/demo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access_token").isString())
                .andExpect(jsonPath("$.user.id").value("usr-demo"));

        String hash = JwtTokenService.hashPassword("SecurePass!2026");
        assertTrue(JwtTokenService.verifyPassword("SecurePass!2026", hash));
        assertFalse(JwtTokenService.verifyPassword("WrongPass!", hash));
    }
}
