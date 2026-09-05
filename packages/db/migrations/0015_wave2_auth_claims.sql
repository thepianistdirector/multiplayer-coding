-- Wave 2 auth fix round 4.
--
-- The re-panel found that 0014 hardened the routes it was aimed at and missed
-- adjacent ones, and that lowercase-on-write broke a legitimate path. Four
-- classes here:
--
--   1. IDENTITY CLAIM. `completeGitHubOAuth` treated "this address matches an
--      existing account" as proof of owning that account, while createLocalUser
--      accepts any address with no verification at all. First writer of an
--      address therefore captured every future OAuth sign-in for it. Email
--      linking now requires a verified claim on the address.
--   2. CASE-INSENSITIVE READS. 0014 canonicalized stored emails but left the
--      password-login lookups exact-match, so an address accepted at
--      registration was rejected at sign-in.
--   3. STEP-UP FLAG, REMAINING ROUTES. 0014 narrowed UPDATE on `sessions` and
--      left INSERT and DELETE, so an actor could insert a pre-stamped session
--      (or delete and replace its own live row) and skip its own reauth.
--   4. GRANT HYGIENE. app_service held EXECUTE and table rights its own call
--      graph never uses, including a second readable copy of the mailbox that
--      0014 had just taken away from app_user.

-- ---------------------------------------------------------------------------
-- 1. Verified email claims
-- ---------------------------------------------------------------------------

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at bigint;

-- Readable by the app, writable only by the trusted role: a self-verifiable
-- claim is not a claim. Enforced by trigger below rather than a column grant,
-- because `users` INSERT is table-level from 0002 and an enumerated column
-- grant would silently drift as columns are added.
GRANT SELECT (email_verified_at) ON users TO app_user;

CREATE OR REPLACE FUNCTION users_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF session_user = 'app_user' THEN
    -- Untrusted writers never assert their own verification state.
    IF TG_OP = 'INSERT' THEN
      NEW.email_verified_at := NULL;
    ELSE
      NEW.email_verified_at := OLD.email_verified_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_guard_trusted_columns_trg ON users;
CREATE TRIGGER users_guard_trusted_columns_trg
  BEFORE INSERT OR UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_guard_trusted_columns();

CREATE OR REPLACE FUNCTION mark_email_verified(p_user_id text, p_at bigint)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'email verification requires app_service'
      USING ERRCODE = '42501';
  END IF;
  UPDATE users
     SET email_verified_at = COALESCE(email_verified_at, p_at)
   WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION mark_email_verified(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mark_email_verified(text, bigint) TO app_service;

-- ---------------------------------------------------------------------------
-- 2. Login lookups match storage
-- ---------------------------------------------------------------------------

-- Both of these compared `email = p_email` while every write path now stores
-- lower(email), so `signIn('Casey@Local.test')` failed for an account that had
-- just been created with that exact string. lower() on both sides also lets
-- these use users_email_lower_idx.
CREATE OR REPLACE FUNCTION lookup_password_hash_for_login(p_email text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_app_user() IS NOT NULL THEN
    RAISE EXCEPTION 'password hash lookup is login-only'
      USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT password_hash FROM users WHERE lower(email) = lower(p_email));
END;
$$;

-- Adds username_claimed_at and email_verified_at: 0014 rebuilt the session read
-- path but not this one, so signIn().user still reported every claimed user as
-- unclaimed and the onboarding gate would bounce them.
DROP FUNCTION IF EXISTS lookup_user_by_email(text);
CREATE FUNCTION lookup_user_by_email(p_email text)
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
  username_claimed_at bigint,
  email_verified_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM users u
  WHERE lower(u.email) = lower(p_email)
$$;

REVOKE ALL ON FUNCTION lookup_user_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_user_by_email(text) TO app_user;

-- The CI account lookup used by OAuth/magic-link now also reports the claim, so
-- the email-link decision can be made without a second round trip.
DROP FUNCTION IF EXISTS lookup_auth_user_by_email_ci(text);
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
  username_claimed_at bigint,
  email_verified_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM users u
  WHERE lower(u.email) = lower(p_email)
  ORDER BY u.id
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION lookup_auth_user_by_email_ci(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_email_ci(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_email_ci(text) TO app_service;

DROP FUNCTION IF EXISTS lookup_auth_user_by_id(text);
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
  username_claimed_at bigint,
  email_verified_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM users u
  WHERE u.id = p_user_id
$$;

REVOKE ALL ON FUNCTION lookup_auth_user_by_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_auth_user_by_id(text) TO app_service;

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
  username_claimed_at bigint,
  email_verified_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM sessions s
  JOIN users u ON u.id = s.user_id
  WHERE s.token = encode(digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    AND s.revoked_at IS NULL
    AND s.expires_at > p_now
$$;

REVOKE ALL ON FUNCTION lookup_session_user(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_session_user(text, bigint) TO app_user;

-- ---------------------------------------------------------------------------
-- 3. Session creation is the only way to get a session row
-- ---------------------------------------------------------------------------

-- 0014 closed `UPDATE sessions SET reauthenticated_at`. INSERT and DELETE were
-- still table-level, so an actor could insert an already-stamped live session,
-- or delete its own live row and re-insert it stamped, and satisfy the step-up
-- gate without a password or a completed auth flow. Route creation through a
-- DEFINER that hard-wires the trusted columns.
CREATE OR REPLACE FUNCTION issue_session(
  p_id text,
  p_user_id text,
  p_token text,
  p_created_at bigint,
  p_expires_at bigint,
  p_ip text,
  p_user_agent text
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Preserves the 0002 own-row rule: a session may only be minted for the
  -- current actor. (Actor impersonation via the GUC remains the documented
  -- Wave-1 residual; this function does not widen it.)
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'sessions may only be issued for the current actor'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO sessions (
    id, user_id, token, created_at, expires_at,
    revoked_at, last_used_at, reauthenticated_at, ip, user_agent
  ) VALUES (
    p_id, p_user_id, p_token, p_created_at, p_expires_at,
    NULL, NULL, NULL, p_ip, p_user_agent
  );
END;
$$;

REVOKE ALL ON FUNCTION issue_session(text, text, text, bigint, bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION issue_session(text, text, text, bigint, bigint, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION issue_session(text, text, text, bigint, bigint, text, text) TO app_service;

REVOKE INSERT, DELETE ON sessions FROM app_user;

-- ---------------------------------------------------------------------------
-- 4. Trim app_service to its own call graph
-- ---------------------------------------------------------------------------

-- These were granted defensively while moving work onto the service pool. No
-- withService caller uses them, and `emails` SELECT in particular recreated the
-- readable-mailbox problem 0014 closed for app_user, one role over.
REVOKE EXECUTE ON FUNCTION consume_oauth_state(text, bigint) FROM app_service;
REVOKE EXECUTE ON FUNCTION consume_magic_link_token(text, bigint) FROM app_service;
REVOKE EXECUTE ON FUNCTION lookup_oauth_identity(text, text) FROM app_service;
REVOKE SELECT, UPDATE ON emails FROM app_service;
GRANT INSERT ON emails TO app_service;
REVOKE INSERT ON sessions FROM app_service;

-- Idempotency fix for 0014: it used IF NOT EXISTS / CREATE OR REPLACE
-- everywhere except this policy, so a re-run died on it.
DROP POLICY IF EXISTS emails_service_all ON emails;
CREATE POLICY emails_service_all ON emails
  FOR ALL TO app_service USING (true) WITH CHECK (true);
