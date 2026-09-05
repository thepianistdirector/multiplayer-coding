-- Wave 2 auth hardening (fix round 3).
--
-- Closes defects found by the WP2-A review panel. Three distinct classes:
--
--   1. Case-insensitive email matching became load-bearing in Wave 2
--      (lookup_auth_user_by_email_ci) without case-insensitive uniqueness, so
--      two accounts could share one mailbox and OAuth/magic-link would bind to
--      whichever id sorted first. Normalize and unique-index lower(email).
--   2. Secret-minting DEFINERs let the CALLER choose the secret. Same class as
--      the oauth_link_identity fix: a caller-chosen token_hash is a login mint.
--      Move token/state creation to app_service and guard in-function.
--   3. emails.body carries a raw magic-link token, and 0002 left emails wide
--      open to app_user (`USING (true)` + full DML). A hashed token table is
--      pointless if the plaintext sits one SELECT away.
--
-- Also adds username_claimed_at to the session read path: the onboarding gate
-- reads it through sessionUser(), and every Postgres caller was seeing it
-- absent, so claimed users looked unclaimed.

-- ---------------------------------------------------------------------------
-- 1. Case-insensitive email identity
-- ---------------------------------------------------------------------------

-- Normalize existing rows before adding the constraint. This fails loudly if
-- case-variant duplicates already exist, which is the correct outcome: they
-- must be merged by hand, not silently collapsed.
UPDATE users SET email = lower(email) WHERE email <> lower(email);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

-- ---------------------------------------------------------------------------
-- 2. Secret minting is a trusted write
-- ---------------------------------------------------------------------------

-- Magic-link tokens: the caller supplies token_hash, so an app_user able to
-- call this could mint a token whose plaintext it knows and redeem it through
-- the public completion path as any address. Same posture as
-- oauth_link_identity: app_service only, with an in-function guard so a future
-- careless GRANT cannot silently reopen it.
CREATE OR REPLACE FUNCTION insert_magic_link_token(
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
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'magic link minting requires app_service'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO magic_link_tokens (
    id, email, user_id, purpose, session_id, redirect_to,
    token_hash, created_at, expires_at, consumed_at
  ) VALUES (
    p_id, lower(p_email), p_user_id, p_purpose, p_session_id, p_redirect_to,
    p_token_hash, p_created_at, p_expires_at, NULL
  );
END;
$$;

-- OAuth states carry the PKCE verifier and the reauth session binding. State
-- creation is likewise a server-side act.
CREATE OR REPLACE FUNCTION insert_oauth_state(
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
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth state minting requires app_service'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO oauth_states (
    id, state_hash, provider, purpose, session_id, redirect_to,
    code_verifier, created_at, expires_at, consumed_at
  ) VALUES (
    p_id, p_state_hash, p_provider, p_purpose, p_session_id, p_redirect_to,
    p_code_verifier, p_created_at, p_expires_at, NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint) FROM app_user;
GRANT EXECUTE ON FUNCTION insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint) TO app_service;

REVOKE ALL ON FUNCTION insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint) FROM app_user;
GRANT EXECUTE ON FUNCTION insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint) TO app_service;

-- ---------------------------------------------------------------------------
-- 3. emails stops being a second inbox
-- ---------------------------------------------------------------------------

-- 0002 created emails_all as USING (true) when the table held notification
-- copy. Wave 2 put a bearer credential in body. Nothing in the app reads this
-- table as app_user, so revoke it outright and let app_service write it.
DROP POLICY IF EXISTS emails_all ON emails;

CREATE POLICY emails_service_all ON emails
  FOR ALL TO app_service USING (true) WITH CHECK (true);

REVOKE ALL ON emails FROM app_user;
GRANT SELECT, INSERT, UPDATE ON emails TO app_service;

-- ---------------------------------------------------------------------------
-- 4. Session step-up state is not self-writable
-- ---------------------------------------------------------------------------

-- 0002 granted own-row UPDATE on every sessions column; 0012 then added
-- reauthenticated_at, which is exactly the flag the membership step-up gate
-- reads. An actor could stamp its own session and skip reauth. Narrow the
-- grant the same way 0013 narrowed invites. Rotation and revocation still need
-- token/expires_at/revoked_at; last_used_at already goes through touch_session.
REVOKE UPDATE ON sessions FROM app_user;
GRANT UPDATE (token, expires_at, revoked_at, last_used_at) ON sessions TO app_user;

-- reauthenticated_at is writable only by the trusted role, which is what the
-- OAuth/magic-link reauth completion now uses.
GRANT SELECT, INSERT, UPDATE ON sessions TO app_service;

-- ---------------------------------------------------------------------------
-- 5. Onboarding state must survive the session read path
-- ---------------------------------------------------------------------------

-- Adding a column to RETURNS TABLE is not a replaceable change, so drop first.
-- Nothing else calls this function (it is a leaf read helper for sessionUser).
DROP FUNCTION IF EXISTS lookup_session_user(text, bigint);

CREATE FUNCTION lookup_session_user(p_token text, p_now bigint)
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
  FROM sessions s
  JOIN users u ON u.id = s.user_id
  WHERE s.token = encode(digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    AND s.revoked_at IS NULL
    AND s.expires_at > p_now
$$;

REVOKE ALL ON FUNCTION lookup_session_user(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_session_user(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_session_user(text, bigint) TO app_service;

-- ---------------------------------------------------------------------------
-- 6. Read helpers used inside the now-trusted begin/reauth transactions
-- ---------------------------------------------------------------------------

-- Minting moved to app_service, so the lookups those transactions perform must
-- be executable by it too. These are the same reads app_user already had; no
-- new capability is granted to the untrusted role.
-- The sessions RLS policies call current_app_user(), so the trusted role needs
-- it to write session rows at all (0002 granted it to app_user only).
GRANT EXECUTE ON FUNCTION current_app_user() TO app_service;
GRANT EXECUTE ON FUNCTION consume_oauth_state(text, bigint) TO app_service;
GRANT EXECUTE ON FUNCTION consume_magic_link_token(text, bigint) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_live_session(text, bigint) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_live_session_by_id(text, bigint) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_id(text) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_email_ci(text) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_oauth_identity(text, text) TO app_service;
