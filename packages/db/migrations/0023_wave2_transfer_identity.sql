-- Wave 2, fix round 13, part 2: what a transfer leaves behind, and who may lock a login.
--
-- Four findings from the round-12 panel, all about the transfer being a change of
-- ownership rather than a change of credentials:
--
--   * The fence compared milliseconds. Strictly-greater admitted a decision made in the
--     same millisecond as the transfer; greater-or-equal would refuse the completion that
--     performed the transfer. The comparison was never the right primitive — the question
--     is "did MY transaction do this transfer", and the transaction id answers it exactly.
--   * The transfer retired the credentials and kept the profile. display_name and bio are
--     served verbatim by getPublicProfile, and there is no edit API this wave, so the
--     mailbox owner was left wearing text the previous holder wrote.
--   * lock_user_login is reachable by app_user and its login-only guard treats an unset
--     GUC as the allowed path, so any holder of app_user credentials can lock an arbitrary
--     user row by id and keep it locked. Round 12 removed the hash from the return value
--     and left the lock primitive granted.
--   * createLocalUser inserts an address without taking the key that adopt_user_email and
--     insert_unclaimed_user both take, so signup was the one writer that did not queue.

-- ---------------------------------------------------------------------------
-- 1. One place to derive the address key
-- ---------------------------------------------------------------------------

-- 0021 wrote `pg_advisory_xact_lock(hashtext(lower(p_email))::bigint)` in two function
-- bodies. Adding a third copy in application code is how the formula drifts and the
-- mutex silently stops being a mutex, so the derivation moves here and the callers name
-- it. Not SECURITY DEFINER: an advisory lock is transaction-scoped and taking one is not
-- a privilege, which is also why the pin in auth.pg.test.ts can assert that this function
-- and the literal expression contend for the same key.
CREATE OR REPLACE FUNCTION lock_email_key(p_email text) RETURNS void
LANGUAGE sql
VOLATILE
AS $$
  SELECT pg_advisory_xact_lock(hashtext(lower(p_email))::bigint);
$$;
REVOKE ALL ON FUNCTION lock_email_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_email_key(text) TO app_user;
GRANT EXECUTE ON FUNCTION lock_email_key(text) TO app_service;

-- ---------------------------------------------------------------------------
-- 2. The transfer records WHICH transaction performed it
-- ---------------------------------------------------------------------------

ALTER TABLE users ADD COLUMN IF NOT EXISTS transferred_xid bigint;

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
  -- The username claim is released but the handle is NOT renamed: renaming freed the old
  -- handle for the party who had just been signed out to register again (round 9 through
  -- 11 covers that story). display_name and bio ARE cleared, which round 11 missed —
  -- getPublicProfile serves both verbatim and this wave ships no way to edit them, so the
  -- mailbox owner inherited whatever the previous holder had written under their address.
  -- The replacement is derived from the handle rather than the address, because the bio is
  -- public and the address is not.
  UPDATE users
     SET email_verified_at = p_at,
         password_hash = p_dead_password_hash,
         username_claimed_at = NULL,
         display_name = username,
         bio = username || ' on MULTIPLAYER',
         transferred_at = p_at,
         transferred_xid = pg_current_xact_id()::text::bigint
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
-- 3. The fence asks about transactions, not milliseconds
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION issue_session(
  p_id text,
  p_user_id text,
  p_token text,
  p_created_at bigint,
  p_expires_at bigint,
  p_ip text,
  p_user_agent text,
  p_decided_at bigint,
  p_refresh_id text,
  p_refresh_token_hash text,
  p_refresh_expires_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transferred_at bigint;
  v_transferred_xid bigint;
BEGIN
  -- Unchanged since 0015 and probed as load-bearing by two reviewers: a session may only
  -- be minted for the current actor, with no exemption for an unset GUC.
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'sessions may only be issued for the current actor'
      USING ERRCODE = '42501';
  END IF;

  SELECT transferred_at, transferred_xid INTO v_transferred_at, v_transferred_xid
    FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user does not exist' USING ERRCODE = '23503';
  END IF;

  -- Greater-OR-EQUAL now, with an exemption for the transaction that performed the
  -- transfer itself.
  --
  -- 0021 used strictly-greater, which was only correct because the transfer and the issue
  -- were separate transactions sharing one Date.now(). A reviewer pointed out both edges:
  -- two completions starting in the same millisecond both passed, and once the completion
  -- became atomic (0022) a >= comparison would have refused the very transaction that had
  -- just earned the account. Comparing transaction ids answers the real question — "did I
  -- do this transfer" — with no dependence on clock granularity.
  --
  -- NULL is refused rather than read as "no transfer": `v_transferred_at > NULL` is NULL,
  -- so a caller that omitted the argument walked straight past the fence.
  --
  -- 40001 (serialization_failure), not 42501: a lost race is retryable and is not a
  -- permissions answer. Raised as 42501 it reached the caller as a raw driver error on a
  -- path two honest users hit by opening two tabs.
  IF p_decided_at IS NULL
     OR (v_transferred_at IS NOT NULL
         AND v_transferred_at >= p_decided_at
         AND (v_transferred_xid IS NULL
              OR v_transferred_xid <> pg_current_xact_id()::text::bigint)) THEN
    RAISE EXCEPTION 'authorization predates an account transfer'
      USING ERRCODE = '40001';
  END IF;

  INSERT INTO sessions (
    id, user_id, token, created_at, expires_at,
    revoked_at, last_used_at, reauthenticated_at, ip, user_agent
  ) VALUES (
    p_id, p_user_id, p_token, p_created_at, p_expires_at,
    NULL, NULL, NULL, p_ip, p_user_agent
  );

  INSERT INTO refresh_tokens (
    id, session_id, token_hash, created_at, expires_at, consumed_at
  ) VALUES (
    p_refresh_id, p_id, p_refresh_token_hash, p_created_at, p_refresh_expires_at, NULL
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. transferred_xid is trusted, and the trigger says so
-- ---------------------------------------------------------------------------

-- The lesson from 0022, applied at the same time as the column instead of a round later:
-- table-level INSERT covers columns added afterwards, so a new trusted column is forged
-- unless the trigger names it.
CREATE OR REPLACE FUNCTION users_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF session_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.email_verified_at := NULL;
      NEW.transferred_at := NULL;
      NEW.transferred_xid := NULL;
    ELSE
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        NEW.email_verified_at := NULL;
      ELSE
        NEW.email_verified_at := OLD.email_verified_at;
      END IF;
      NEW.transferred_at := OLD.transferred_at;
      NEW.transferred_xid := OLD.transferred_xid;
    END IF;
    NEW.is_platform_admin := false;
    NEW.is_jam_host := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_guard_trusted_columns_trg ON users;
CREATE TRIGGER users_guard_trusted_columns_trg
  BEFORE INSERT OR UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_guard_trusted_columns();

-- ---------------------------------------------------------------------------
-- 5. Password login is a trusted operation
-- ---------------------------------------------------------------------------

-- Both halves of password login now require app_service, and both check it themselves.
--
-- The reviewer's point about lock_user_login is that the login-only guard
-- (`current_app_user() IS NULL`) makes the unauthenticated case the ALLOWED case, so with
-- app_user credentials it is a lock-any-row-by-id primitive held for as long as the caller
-- keeps its transaction open. Round 12 stopped it returning the hash and left that
-- standing. The pool-level and role-level lock_timeout are not a ceiling on it either:
-- the waiter times out, the holder does not.
--
-- lookup_password_hash_for_login goes with it. Nothing else calls either function, and
-- password sign-in now runs on the service pool (see pg/sessions.ts), so this is a
-- reachability change, not a behaviour change. The in-function guard means restoring the
-- grant is not enough — the shape every other trusted helper in this wave already has.
DROP FUNCTION IF EXISTS lookup_password_hash_for_login(text);
CREATE OR REPLACE FUNCTION lookup_password_hash_for_login(p_email text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'password login requires app_service'
      USING ERRCODE = '42501';
  END IF;
  -- Login-only: an actor with a session has no business reading a hash.
  IF current_app_user() IS NOT NULL THEN
    RAISE EXCEPTION 'password login is login-only'
      USING ERRCODE = '42501';
  END IF;
  SELECT password_hash INTO v_hash FROM users WHERE lower(email) = lower(p_email);
  RETURN v_hash;
END;
$$;
REVOKE ALL ON FUNCTION lookup_password_hash_for_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_password_hash_for_login(text) TO app_service;

DROP FUNCTION IF EXISTS lock_user_login(text, text);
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
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'login lock requires app_service'
      USING ERRCODE = '42501';
  END IF;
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
GRANT EXECUTE ON FUNCTION lock_user_login(text, text) TO app_service;

-- The third call the login transaction makes. It stays granted to app_user (the actor's
-- own profile read goes through it) and app_service is added because sign-in as a whole
-- moved onto the service pool. Widening a read that already returns one row for an address
-- the caller named, to a role that could read the table anyway.
GRANT EXECUTE ON FUNCTION lookup_user_by_email(text) TO app_service;
