CREATE INDEX IF NOT EXISTS idx_timeline_order ON kafka_event_stream(aggregate_id, created_at);
