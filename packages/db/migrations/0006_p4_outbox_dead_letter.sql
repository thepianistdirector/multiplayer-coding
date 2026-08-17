-- WP-P4: outbox dead-letter column required by drainOutbox.
-- processed_at = success; attempts increment on handler failure;
-- dead_lettered_at is set when attempts reach maxAttempts.

ALTER TABLE outbox ADD COLUMN IF NOT EXISTS dead_lettered_at bigint;

CREATE INDEX IF NOT EXISTS outbox_pending_idx
  ON outbox (created_at, id)
  WHERE processed_at IS NULL AND dead_lettered_at IS NULL;
