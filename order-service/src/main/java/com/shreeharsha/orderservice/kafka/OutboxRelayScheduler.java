package com.shreeharsha.orderservice.kafka;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shreeharsha.nexuscommon.event.EventEnvelope;
import com.shreeharsha.orderservice.model.OutboxEvent;
import com.shreeharsha.orderservice.model.SagaTraceEvent;
import com.shreeharsha.orderservice.repository.OutboxEventRepository;
import com.shreeharsha.orderservice.repository.SagaTraceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.concurrent.TimeUnit;

@Component
public class OutboxRelayScheduler {
    private static final Logger log = LoggerFactory.getLogger(OutboxRelayScheduler.class);
    private final OutboxEventRepository outboxRepo;
    private final SagaTraceRepository traceRepo;
    private final KafkaTemplate<String, Object> kafkaTemplate;
    private final ObjectMapper objectMapper;
    private volatile boolean schedulerEnabled = true;

    public OutboxRelayScheduler(
            OutboxEventRepository outboxRepo,
            SagaTraceRepository traceRepo,
            KafkaTemplate<String, Object> kafkaTemplate,
            ObjectMapper objectMapper
    ) {
        this.outboxRepo = outboxRepo;
        this.traceRepo = traceRepo;
        this.kafkaTemplate = kafkaTemplate;
        this.objectMapper = objectMapper;
    }

    @Value("${nexus.outbox.scheduler.enabled:true}")
    public void setSchedulerEnabled(boolean schedulerEnabled) {
        this.schedulerEnabled = schedulerEnabled;
    }

    @Scheduled(fixedDelay = 150)
    @Transactional
    public void pollAndPublish() {
        if (!schedulerEnabled) return;
        relayPending(false);
    }

    @Transactional
    public int relayPending(boolean recoverSimulatedCrashes) {
        List<OutboxEvent> pending = outboxRepo.findTop20ByStatusOrderByCreatedAtAsc("PENDING");
        int publishedCount = 0;

        for (OutboxEvent event : pending) {
            try {
                EventEnvelope envelope = objectMapper.readValue(event.getPayloadJson(), EventEnvelope.class);
                if (!recoverSimulatedCrashes && "OUTBOX_CRASH".equalsIgnoreCase(envelope.getFailureMode())) {
                    // Intentionally leave PENDING to demonstrate DB outbox survival across broker/publisher crash
                    continue;
                }
                if (recoverSimulatedCrashes && "OUTBOX_CRASH".equalsIgnoreCase(envelope.getFailureMode())) {
                    envelope.setFailureMode("NONE");
                    envelope.setAttempt(envelope.getAttempt() + 1);
                }

                long t0 = System.nanoTime();
                if ("DELAYED_EVENT".equalsIgnoreCase(envelope.getFailureMode())) {
                    Thread.sleep(250);
                }
                kafkaTemplate.send(event.getTopic(), event.getAggregateId(), envelope).get(5, TimeUnit.SECONDS);

                if ("DUPLICATE_EVENT".equalsIgnoreCase(envelope.getFailureMode())) {
                    kafkaTemplate.send(event.getTopic(), event.getAggregateId(), envelope).get(5, TimeUnit.SECONDS);
                }

                long ms = Math.max(1L, (System.nanoTime() - t0) / 1_000_000L);
                event.setStatus("PUBLISHED");
                event.setPublishedAt(Instant.now());
                outboxRepo.save(event);

                traceRepo.save(new SagaTraceEvent(
                        event.getAggregateId(),
                        event.getCorrelationId(),
                        "OUTBOX_RELAY_PUBLISHED",
                        "order-service",
                        "PUBLISHED",
                        ms,
                        event.getRetryCount() + 1,
                        false,
                        "Published " + event.getEventType() + " to Kafka topic " + event.getTopic()
                ));
                publishedCount++;
            } catch (Exception ex) {
                log.warn("Outbox publish failed for event {}: {}", event.getId(), ex.getMessage());
                event.setRetryCount(event.getRetryCount() + 1);
                event.setLastError(ex.getMessage());
                if (event.getRetryCount() >= 5) {
                    event.setStatus("FAILED");
                }
                outboxRepo.save(event);
            }
        }
        return publishedCount;
    }
}
