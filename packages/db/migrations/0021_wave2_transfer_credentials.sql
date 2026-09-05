-- Wave 2, fix round 12.
--
-- Five findings from the round-11 panel, all in code this wave introduced.

-- ---------------------------------------------------------------------------
-- 1. A transfer must retire EVERY credential, not just two of them
-- ---------------------------------------------------------------------------

-- claim_unverified_account retired the password and revoked the sessions and left
-- the previous holder's GitHub identity attached. An OAuth identity is a credential:
-- leaving it linked means the party who was just removed can sign straight back into
-- the account the mailbox owner now holds. A reviewer found the same class from the
-- other end — an OAuth completion that began before the transfer inserts its session
-- after the revoke, because the authorization decision was made against a row that no
-- longer exists in that form.
--
-- Both halves are fixed here: the link is deleted, and issue_session refuses a
-- decision that predates the transfer.
--
-- I could not reach either state through the public contract (an account holding an
-- identity is always proven today, and a proven account is never transferred), so
-- this is defence in depth rather than a live hole. It is worth the migration because
-- the invariant that makes it unreachable lives in four separate call sites, and the
-- consequence if any of them drifts is silent account sharing.

ALTER TABLE users ADD COLUMN IF NOT EXISTS transferred_at bigint;

-- Trusted column: app_user gets no grant on it, so the guard trigger does not need to
-- defend it. Recorded on the row rather than derived from the sessions table because
-- "when did this account change hands" must survive session pruning.

DROP FUNCTION IF EXISTS claim_unverified_account(text, bigint, text);
CREATE OR REPLACE FUNCTION claim_unverified_account(
  p_user_id text,
  p_at bigint,
  p_dead_password_hash text
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claimed text;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'claiming an account requires app_service'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The guard is in the UPDATE, not in an earlier SELECT: a proven account keeps its
  -- password, and two honest completions racing is not an error.
  --
  -- The username claim is released but the handle is NOT renamed to pending-*.
  -- Round 9 renamed it so the mailbox owner could rename; clearing username_claimed_at
  -- is what allows that, and the rename was the part that caused harm — it freed the
  -- old handle, so the party who had just been signed out could register it again on a
  -- fresh account before the owner chose. Keeping the string parks the handle on the
  -- account that now owns it, and the owner renames whenever they like.
  UPDATE users
     SET email_verified_at = p_at,
         password_hash = p_dead_password_hash,
         username_claimed_at = NULL,
         transferred_at = p_at
   WHERE id = p_user_id
     AND email_verified_at IS NULL
  RETURNING id INTO v_claimed;

  IF v_claimed IS NULL THEN
    RETURN false;
  END IF;

  UPDATE sessions
     SET revoked_at = p_at
   WHERE user_id = p_user_id
     AND revoked_at IS NULL;

  -- The credential that was missed. Without this the previous holder's provider
  -- sign-in still resolves identity-first into the transferred account.
  DELETE FROM oauth_identities WHERE user_id = p_user_id;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION claim_unverified_account(text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_unverified_account(text, bigint, text) TO app_service;

-- ---------------------------------------------------------------------------
-- 2. A session may not be issued on a decision older than the transfer
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS issue_session(text, text, text, bigint, bigint, text, text);
CREATE OR REPLACE FUNCTION issue_session(
  p_id text,
  p_user_id text,
  p_token text,
  p_created_at bigint,
  p_expires_at bigint,
  p_ip text,
  p_user_agent text,
  p_decided_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transferred_at bigint;
BEGIN
  -- Unchanged from 0015 and load-bearing (a reviewer probed it): a session may only be
  -- minted for the current actor, with no exemption for an unset GUC.
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'sessions may only be issued for the current actor'
      USING ERRCODE = '42501';
  END IF;

  -- Serializes against a transfer. Lock order stays users -> sessions, matching
  -- claim_unverified_account.
  SELECT transferred_at INTO v_transferred_at
    FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user does not exist' USING ERRCODE = '23503';
  END IF;

  -- The lock alone only ORDERS the insert; it does not revalidate what the caller
  -- decided before waiting. Strictly greater, so the completion that performed the
  -- transfer (same p_at) still gets its session, while anything decided earlier does
  -- not. p_decided_at is passed by every caller, and a caller with no prior decision
  -- passes the same instant it is issuing at.
  IF v_transferred_at IS NOT NULL AND v_transferred_at > p_decided_at THEN
    RAISE EXCEPTION 'authorization predates an account transfer'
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
REVOKE ALL ON FUNCTION issue_session(text, text, text, bigint, bigint, text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION issue_session(text, text, text, bigint, bigint, text, text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION issue_session(text, text, text, bigint, bigint, text, text, bigint) TO app_service;

-- ---------------------------------------------------------------------------
-- 3. The login lock must not hand out password hashes
-- ---------------------------------------------------------------------------

-- 0020 added lock_user_password_hash, granted EXECUTE to app_user, and had it RETURN
-- the hash. The login-only guard is `current_app_user() IS NULL`, so an unset GUC is
-- the *allowed* path — which means anyone holding app_user credentials could read any
-- account's hash by id and, because the function takes FOR UPDATE, hold that row for
-- as long as they kept the transaction open.
--
-- The comparison is what the caller actually needs, so it happens here and only a
-- boolean comes back. Nothing is gained by returning the hash, and a primitive that
-- both reveals a secret and holds a lock is not one to leave granted.
DROP FUNCTION IF EXISTS lock_user_password_hash(text);
CREATE OR REPLACE FUNCTION lock_user_login(p_user_id text, p_expected_hash text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
BEGIN
  IF current_app_user() IS NOT NULL THEN
    RAISE EXCEPTION 'login lock is login-only'
      USING ERRCODE = '42501';
  END IF;
  SELECT password_hash INTO v_hash FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  RETURN v_hash IS NOT DISTINCT FROM p_expected_hash;
END;
$$;
REVOKE ALL ON FUNCTION lock_user_login(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_user_login(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION lock_user_login(text, text) TO app_service;

-- ---------------------------------------------------------------------------
-- 4. Timeouts belong on the role, not only on our pool
-- ---------------------------------------------------------------------------

-- Round 11 set lock_timeout and idle_in_transaction_session_timeout as connection
-- options in packages/db/src/pool.ts, and my notes then claimed a stuck lock holder
-- could no longer cause an outage. That was wrong: those options bind our own client.
-- A credential holder connecting with their own client inherited nothing, so the
-- bound wait applied to exactly the party that was not the threat.
ALTER ROLE app_user SET lock_timeout = '3s';
ALTER ROLE app_user SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE app_service SET lock_timeout = '3s';
ALTER ROLE app_service SET idle_in_transaction_session_timeout = '15s';

-- ---------------------------------------------------------------------------
-- 5. Refresh tokens: consumption is one-way and the hash is immutable
-- ---------------------------------------------------------------------------

-- 0016 made session revocation one-way and left refresh_tokens as a plain grant. A
-- reviewer showed the consequence, and I reproduced it: app_user can set consumed_at
-- back to NULL on its own row and overwrite token_hash with a value it chooses. That
-- undoes rotation and parks a known token beside a live session, which is exactly the
-- reuse-detection property the family revocation exists to enforce.
--
-- A trigger rather than a REVOKE, because the honest rotation path does need UPDATE:
-- it moves consumed_at forward, which this still allows.
CREATE OR REPLACE FUNCTION refresh_tokens_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.consumed_at IS NOT NULL THEN
      NEW.consumed_at := OLD.consumed_at;
    END IF;
    NEW.token_hash := OLD.token_hash;
    NEW.session_id := OLD.session_id;
    NEW.expires_at := OLD.expires_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS refresh_tokens_guard_trusted_columns_trg ON refresh_tokens;
CREATE TRIGGER refresh_tokens_guard_trusted_columns_trg
  BEFORE UPDATE ON refresh_tokens
  FOR EACH ROW EXECUTE FUNCTION refresh_tokens_guard_trusted_columns();

-- ---------------------------------------------------------------------------
-- 6. Adoption: refuse synthetic targets, and serialize against account creation
-- ---------------------------------------------------------------------------

-- Two defects in the function 0020 shipped:
--
-- (a) Adopting the account's CURRENT placeholder onto itself passed both guards. The
--     address does not change, so the trigger never clears proof, and the second
--     UPDATE stamped it — a synthetic address marked mailbox-proven, which is the one
--     state another pin asserts can never exist.
--
-- (b) EXISTS is not a lock. A reviewer reproduced the split adoption was written to
--     close, using nothing more exotic than a slow provider token exchange: the
--     magic-link click inserts a second account on the same address while the OAuth
--     exchange is in flight, adoption then finds the address taken and returns false,
--     and the account stays stranded on its placeholder for good.
--
-- The advisory lock is keyed on the address, so adoption and account creation queue
-- behind each other instead of both testing a stale EXISTS. It is taken in
-- insert_unclaimed_user too, or the ordering would only be enforced from one side.
-- The unique index remains the last word — the EXISTS check exists to return false
-- rather than raise, and a reviewer correctly noted that removing it alone changes
-- nothing observable.
CREATE OR REPLACE FUNCTION adopt_user_email(
  p_user_id text,
  p_email text,
  p_at bigint
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current text;
  v_adopted text;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'adopting an address requires app_service'
      USING ERRCODE = '42501';
  END IF;

  -- A synthetic address is never a valid target. Only this server can compute one, so
  -- a caller asking to adopt one is either confused or passing through a value it
  -- should not have; either way there is no mailbox behind it to prove.
  IF lower(p_email) LIKE '%@placeholder.invalid' THEN
    RETURN false;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(lower(p_email))::bigint);

  SELECT email INTO v_current FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_current NOT LIKE '%@placeholder.invalid' THEN
    RETURN false;
  END IF;
  IF lower(v_current) = lower(p_email) THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1 FROM users WHERE lower(email) = lower(p_email) AND id <> p_user_id
  ) THEN
    RETURN false;
  END IF;

  -- Two statements because users_guard_trusted_columns clears email_verified_at on any
  -- address change, for every role, deliberately: proof is a claim about one specific
  -- mailbox. A single UPDATE setting both commits the address with the proof stripped.
  UPDATE users SET email = lower(p_email) WHERE id = p_user_id
  RETURNING email INTO v_adopted;
  IF v_adopted IS NULL THEN
    RETURN false;
  END IF;
  UPDATE users SET email_verified_at = p_at WHERE id = p_user_id;
  RETURN true;
EXCEPTION
  WHEN unique_violation THEN
    RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION adopt_user_email(text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION adopt_user_email(text, text, bigint) TO app_service;

CREATE OR REPLACE FUNCTION insert_unclaimed_user(
  p_id text,
  p_email text,
  p_username text,
  p_display_name text,
  p_password_hash text,
  p_bio text,
  p_locale text,
  p_created_at bigint,
  p_email_verified_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'unclaimed user creation requires app_service'
      USING ERRCODE = '42501';
  END IF;
  -- Same key as adopt_user_email, so the two cannot both decide the address is free.
  PERFORM pg_advisory_xact_lock(hashtext(lower(p_email))::bigint);
  INSERT INTO users (
    id, email, username, display_name, password_hash, bio, locale,
    is_platform_admin, is_jam_host, created_at, username_claimed_at, email_verified_at
  ) VALUES (
    p_id, lower(p_email), p_username, p_display_name, p_password_hash, p_bio, p_locale,
    false, false, p_created_at, NULL, p_email_verified_at
  );
END;
$$;
REVOKE ALL ON FUNCTION insert_unclaimed_user(
  text, text, text, text, text, text, text, bigint, bigint
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION insert_unclaimed_user(
  text, text, text, text, text, text, text, bigint, bigint
) TO app_service;
