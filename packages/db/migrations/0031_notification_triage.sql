ALTER TABLE notifications
  ADD COLUMN category text,
  ADD COLUMN target_url text,
  ADD COLUMN read_at bigint,
  ADD COLUMN archived_at bigint,
  ADD CONSTRAINT notifications_category_check CHECK (
    category IS NULL OR category IN (
      'GENERAL',
      'MENTION',
      'REPLY',
      'PROJECT',
      'PROPOSAL',
      'TASK',
      'REVIEW',
      'RELEASE',
      'JAM'
    )
  ),
  ADD CONSTRAINT notifications_target_url_check CHECK (
    target_url IS NULL OR btrim(target_url) <> ''
  );

CREATE INDEX notifications_inbox_order_idx
  ON notifications (user_id, created_at DESC, id DESC);

CREATE INDEX notifications_active_inbox_order_idx
  ON notifications (user_id, created_at DESC, id DESC)
  WHERE archived_at IS NULL;
