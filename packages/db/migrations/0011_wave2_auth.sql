-- Wave 2 auth (WP2-A): GitHub OAuth + magic-link tables, RLS, and
-- token-gated DEFINER helpers. Session issuance stays in WP2-B (0012).

-- ---------------------------------------------------------------------------
-- 1. Tables (names/indexes match packages/db/src/schema.ts)
-- ---------------------------------------------------------------------------
CREATE TABLE oauth_identities (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_user_id text NOT NULL,
  login text NOT NULL,
  created_at bigint NOT NULL
);
CREATE UNIQUE INDEX oauth_identities_provider_user_idx
  ON oauth_identities (provider, provider_user_id);

CREATE TABLE oauth_states (
  id text PRIMARY KEY,
  state_hash text NOT NULL,
  provider text NOT NULL,
  purpose text NOT NULL,
  session_id text REFERENCES sessions (id) ON DELETE SET NULL,
  redirect_to text NOT NULL,
  code_verifier text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  consumed_at bigint
);
CREATE UNIQUE INDEX oauth_states_state_hash_idx ON oauth_states (state_hash);

CREATE TABLE magic_link_tokens (
  id text PRIMARY KEY,
  email text NOT NULL,
  user_id text REFERENCES users (id) ON DELETE SET NULL,
  purpose text NOT NULL,
  session_id text REFERENCES sessions (id) ON DELETE SET NULL,
  redirect_to text NOT NULL,
  token_hash text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  consumed_at bigint
);
CREATE UNIQUE INDEX magic_link_tokens_token_hash_idx ON magic_link_tokens (token_hash);

-- ---------------------------------------------------------------------------
-- 2. RLS: enable + FORCE; deny-all base except own-row identity SELECT
-- ---------------------------------------------------------------------------
ALTER TABLE oauth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_states FORCE ROW LEVEL SECURITY;
ALTER TABLE magic_link_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE magic_link_tokens FORCE ROW LEVEL SECURITY;

CREATE POLICY oauth_identities_select ON oauth_identities
  FOR SELECT USING (user_id = current_app_user());

-- oauth_states / magic_link_tokens: no app_user policies (deny-all). Writes
-- go through DEFINER helpers below.

REVOKE ALL ON TABLE oauth_identities FROM PUBLIC;
REVOKE ALL ON TABLE oauth_states FROM PUBLIC;
REVOKE ALL ON TABLE magic_link_tokens FROM PUBLIC;

REVOKE INSERT, UPDATE, DELETE ON oauth_identities FROM app_user;
REVOKE INSERT, UPDATE, DELETE ON oauth_states FROM app_user;
REVOKE INSERT, UPDATE, DELETE ON magic_link_tokens FROM app_user;

GRANT SELECT ON oauth_identities TO app_user;
GRANT SELECT ON oauth_states TO app_user;
GRANT SELECT ON magic_link_tokens TO app_user;

-- ---------------------------------------------------------------------------
-- 3. DEFINER helpers (SECURITY DEFINER SET search_path = public)
-- ---------------------------------------------------------------------------
CREATE FUNCTION insert_oauth_state(
  p_id text,
  p_state_hash text,
  p_provider text,
  p_purpose text,
  p_session_id text,
  p_redirect_to text,
  p_code_verifier text,
  p_created_at bigint,
  p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO oauth_states (
    id, state_hash, provider, purpose, session_id, redirect_to,
    code_verifier, created_at, expires_at, consumed_at
  ) VALUES (
    p_id, p_state_hash, p_provider, p_purpose, p_session_id, p_redirect_to,
    p_code_verifier, p_created_at, p_expires_at, NULL
  );
END;
$$;

CREATE FUNCTION consume_oauth_state(p_state_hash text, p_now bigint)
RETURNS TABLE (
  id text,
  state_hash text,
  provider text,
  purpose text,
  session_id text,
  redirect_to text,
  code_verifier text,
  created_at bigint,
  expires_at bigint,
  consumed_at bigint
)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE oauth_states
     SET consumed_at = p_now
   WHERE state_hash = p_state_hash
     AND consumed_at IS NULL
     AND expires_at > p_now
  RETURNING
    oauth_states.id,
    oauth_states.state_hash,
    oauth_states.provider,
    oauth_states.purpose,
    oauth_states.session_id,
    oauth_states.redirect_to,
    oauth_states.code_verifier,
    oauth_states.created_at,
    oauth_states.expires_at,
    oauth_states.consumed_at;
$$;

CREATE FUNCTION insert_magic_link_token(
  p_id text,
  p_email text,
  p_user_id text,
  p_purpose text,
  p_session_id text,
  p_redirect_to text,
  p_token_hash text,
  p_created_at bigint,
  p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO magic_link_tokens (
    id, email, user_id, purpose, session_id, redirect_to,
    token_hash, created_at, expires_at, consumed_at
  ) VALUES (
    p_id, p_email, p_user_id, p_purpose, p_session_id, p_redirect_to,
    p_token_hash, p_created_at, p_expires_at, NULL
  );
END;
$$;

CREATE FUNCTION consume_magic_link_token(p_token_hash text, p_now bigint)
RETURNS TABLE (
  id text,
  email text,
  user_id text,
  purpose text,
  session_id text,
  redirect_to text,
  token_hash text,
  created_at bigint,
  expires_at bigint,
  consumed_at bigint
)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE magic_link_tokens
     SET consumed_at = p_now
   WHERE token_hash = p_token_hash
     AND consumed_at IS NULL
     AND expires_at > p_now
  RETURNING
    magic_link_tokens.id,
    magic_link_tokens.email,
    magic_link_tokens.user_id,
    magic_link_tokens.purpose,
    magic_link_tokens.session_id,
    magic_link_tokens.redirect_to,
    magic_link_tokens.token_hash,
    magic_link_tokens.created_at,
    magic_link_tokens.expires_at,
    magic_link_tokens.consumed_at;
$$;

CREATE FUNCTION lookup_oauth_identity(p_provider text, p_provider_user_id text)
RETURNS TABLE (
  id text,
  user_id text,
  provider text,
  provider_user_id text,
  login text,
  created_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, i.user_id, i.provider, i.provider_user_id, i.login, i.created_at
  FROM oauth_identities i
  WHERE i.provider = p_provider
    AND i.provider_user_id = p_provider_user_id
$$;

-- Identity linking is a trusted write. app_user can create and consume auth
-- states through the public auth flow, so a consumed state is not sufficient
-- authorization to choose an arbitrary target user. Only app_service may call
-- this function; the recent consumed-state check remains defense in depth.
CREATE FUNCTION oauth_link_identity(
  p_user_id text,
  p_provider text,
  p_provider_user_id text,
  p_login text,
  p_id text,
  p_created_at bigint,
  p_state_hash text,
  p_now bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth identity link requires app_service'
      USING ERRCODE = '42501';
  END IF;
  IF p_provider <> 'github' THEN
    RAISE EXCEPTION 'unsupported oauth identity provider'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM oauth_states
    WHERE state_hash = p_state_hash
      AND provider = p_provider
      AND consumed_at IS NOT NULL
      AND consumed_at > p_now - 60000
      AND consumed_at <= p_now
  ) THEN
    RAISE EXCEPTION 'oauth identity link requires a recently consumed state'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO oauth_identities (
    id, user_id, provider, provider_user_id, login, created_at
  ) VALUES (
    p_id, p_user_id, p_provider, p_provider_user_id, p_login, p_created_at
  );
END;
$$;

CREATE FUNCTION lookup_auth_user_by_id(p_user_id text)
RETURNS TABLE (
  id text,
  email text,
  username text,
  display_name text,
  bio text,
  locale text,
  is_platform_admin boolean,
  is_jam_host boolean,
  created_at bigint,
  username_claimed_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at, u.username_claimed_at
  FROM users u
  WHERE u.id = p_user_id
$$;

CREATE FUNCTION lookup_auth_user_by_email_ci(p_email text)
RETURNS TABLE (
  id text,
  email text,
  username text,
  display_name text,
  bio text,
  locale text,
  is_platform_admin boolean,
  is_jam_host boolean,
  created_at bigint,
  username_claimed_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at, u.username_claimed_at
  FROM users u
  WHERE lower(u.email) = lower(p_email)
  ORDER BY u.id
  LIMIT 1
$$;

-- 0011 is applied before 0012 adds sessions.revoked_at. Plan the revoked
-- filter at runtime so this function stays valid on both sides of 0012.
CREATE FUNCTION lookup_live_session_by_id(p_session_id text, p_now bigint)
RETURNS TABLE (id text, user_id text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sessions'
      AND column_name = 'revoked_at'
  ) THEN
    RETURN QUERY EXECUTE
      'SELECT s.id, s.user_id
         FROM sessions s
        WHERE s.id = $1
          AND s.expires_at > $2
          AND s.revoked_at IS NULL'
      USING p_session_id, p_now;
  ELSE
    RETURN QUERY
      SELECT s.id, s.user_id
      FROM sessions s
      WHERE s.id = p_session_id
        AND s.expires_at > p_now;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION consume_oauth_state(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION consume_magic_link_token(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_oauth_identity(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION oauth_link_identity(text, text, text, text, text, bigint, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_auth_user_by_id(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_auth_user_by_email_ci(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_live_session_by_id(text, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION consume_oauth_state(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION consume_magic_link_token(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_oauth_identity(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION oauth_link_identity(text, text, text, text, text, bigint, text, bigint) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_email_ci(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_live_session_by_id(text, bigint) TO app_user;
