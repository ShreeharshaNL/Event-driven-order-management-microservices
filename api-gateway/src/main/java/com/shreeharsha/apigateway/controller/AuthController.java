package com.shreeharsha.apigateway.controller;

import com.shreeharsha.nexuscommon.security.JwtTokenService;
import jakarta.annotation.PostConstruct;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final JwtTokenService jwt;
    private final Map<String, UserRecord> usersByEmail = new ConcurrentHashMap<>();

    public record RegisterRequest(
            @NotBlank @Size(min = 2, max = 80) String name,
            @NotBlank @Email String email,
            @NotBlank @Size(min = 8, max = 128) String password
    ) {}

    public record LoginRequest(
            @NotBlank @Email String email,
            @NotBlank String password
    ) {}

    private record UserRecord(String id, String name, String email, String passwordHash, String role) {}

    public AuthController(JwtTokenService jwt) {
        this.jwt = jwt;
    }

    @PostConstruct
    void seedDemoUser() {
        String demoHash = JwtTokenService.hashPassword("DemoReviewer!2026");
        usersByEmail.put("demo@shreeharsha.online", new UserRecord("usr-demo", "Portfolio Demo Reviewer", "demo@shreeharsha.online", demoHash, "ROLE_DEMO"));
    }

    @PostMapping("/register")
    public ResponseEntity<Map<String, Object>> register(@Valid @RequestBody RegisterRequest req) {
        String email = req.email().trim().toLowerCase();
        if (usersByEmail.containsKey(email)) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "Account already registered"));
        }
        String id = "usr-" + UUID.randomUUID().toString().substring(0, 12);
        UserRecord rec = new UserRecord(id, req.name().trim(), email, JwtTokenService.hashPassword(req.password()), "ROLE_USER");
        usersByEmail.put(email, rec);
        String token = jwt.issueToken(rec.id(), rec.email(), rec.name(), rec.role());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "access_token", token,
                "token_type", "bearer",
                "user", Map.of("id", rec.id(), "name", rec.name(), "email", rec.email(), "role", rec.role())
        ));
    }

    @PostMapping("/login")
    public ResponseEntity<Map<String, Object>> login(@Valid @RequestBody LoginRequest req) {
        UserRecord rec = usersByEmail.get(req.email().trim().toLowerCase());
        if (rec == null || !JwtTokenService.verifyPassword(req.password(), rec.passwordHash())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Invalid credentials"));
        }
        String token = jwt.issueToken(rec.id(), rec.email(), rec.name(), rec.role());
        return ResponseEntity.ok(Map.of(
                "access_token", token,
                "token_type", "bearer",
                "user", Map.of("id", rec.id(), "name", rec.name(), "email", rec.email(), "role", rec.role())
        ));
    }

    @PostMapping("/demo")
    public ResponseEntity<Map<String, Object>> demoSession() {
        UserRecord rec = usersByEmail.get("demo@shreeharsha.online");
        String token = jwt.issueToken(rec.id(), rec.email(), rec.name(), rec.role());
        return ResponseEntity.ok(Map.of(
                "access_token", token,
                "token_type", "bearer",
                "user", Map.of("id", rec.id(), "name", rec.name(), "email", rec.email(), "role", rec.role())
        ));
    }
}
