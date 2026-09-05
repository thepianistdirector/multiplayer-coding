-- Wave 2 sessions (WP2-B): hashed session tokens, refresh rotation, reauth.
-- The sessions.token column keeps its name and stores SHA-256 hex from this
-- migration onward. Existing raw-token rows are left in place and fail closed
-- (hashed lookups never match them). No data rewrite.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS revoked_at bigint;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_used_at bigint;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS reauthenticated_at bigint;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent text;

CREATE TABLE refresh_tokens (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  consumed_at bigint
);
CREATE UNIQUE INDEX refresh_tokens_token_hash_idx ON refresh_tokens (token_hash);

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;

CREATE POLICY refresh_tokens_select ON refresh_tokens FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM sessions s
    WHERE s.id = session_id AND s.user_id = current_app_user()
  )
);
CREATE POLICY refresh_tokens_insert ON refresh_tokens FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM sessions s
    WHERE s.id = session_id AND s.user_id = current_app_user()
  )
);
CREATE POLICY refresh_tokens_update ON refresh_tokens FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM sessions s
    WHERE s.id = session_id AND s.user_id = current_app_user()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM sessions s
    WHERE s.id = session_id AND s.user_id = current_app_user()
  )
);
CREATE POLICY refresh_tokens_delete ON refresh_tokens FOR DELETE USING (
  EXISTS (
    SELECT 1 FROM sessions s
    WHERE s.id = session_id AND s.user_id = current_app_user()
  )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON refresh_tokens TO app_user;

-- Hash-matching replacement. Callers still pass the raw cookie token;
-- the function hashes it so unowned authz.lookupSessionUser stays valid.
CREATE OR REPLACE FUNCTION lookup_session_user(p_token text, p_now bigint)
RETURNS TABLE (
  id text,
  email text,
  username text,
  display_name text,
  bio text,
  locale text,
  is_platform_admin boolean,
  is_jam_host boolean,
  created_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at
  FROM sessions s
  JOIN users u ON u.id = s.user_id
  WHERE s.token = encode(digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    AND s.revoked_at IS NULL
    AND s.expires_at > p_now
$$;

CREATE OR REPLACE FUNCTION lookup_live_session(p_token text, p_now bigint)
RETURNS SETOF sessions
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.*
  FROM sessions s
  WHERE s.token = encode(digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    AND s.revoked_at IS NULL
    AND s.expires_at > p_now
$$;

CREATE OR REPLACE FUNCTION touch_session(p_token_hash text, p_at bigint)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE sessions
  SET last_used_at = p_at
  WHERE token = p_token_hash
    AND revoked_at IS NULL
    AND expires_at > p_at
    AND (last_used_at IS NULL OR p_at - last_used_at >= 60000);
END;
$$;

-- Anonymous refresh path: lock the refresh + parent session rows and return
-- them (including consumed_at) so the app can distinguish reuse vs unknown
-- while still throwing one generic UNAUTHORIZED outward. Does not consume;
-- the app marks consumed only after expiry/revocation checks.
CREATE OR REPLACE FUNCTION consume_refresh_token(p_token_hash text, p_now bigint)
RETURNS TABLE (
  id text,
  session_id text,
  token_hash text,
  created_at bigint,
  expires_at bigint,
  consumed_at bigint,
  session_user_id text,
  session_revoked_at bigint,
  session_expires_at bigint
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- p_now is part of the specified signature; reuse/expiry are applied in-app.
  PERFORM p_now;
  RETURN QUERY
  SELECT
    rt.id,
    rt.session_id,
    rt.token_hash,
    rt.created_at,
    rt.expires_at,
    rt.consumed_at,
    s.user_id,
    s.revoked_at,
    s.expires_at
  FROM refresh_tokens rt
  JOIN sessions s ON s.id = rt.session_id
  WHERE rt.token_hash = p_token_hash
  FOR UPDATE OF rt, s;
END;
$$;

REVOKE ALL ON FUNCTION lookup_session_user(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_live_session(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION touch_session(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION consume_refresh_token(text, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION lookup_session_user(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_live_session(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION touch_session(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION consume_refresh_token(text, bigint) TO app_user;
