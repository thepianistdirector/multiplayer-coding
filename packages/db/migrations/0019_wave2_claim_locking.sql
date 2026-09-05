-- Wave 2, fix round 9.
--
-- The adversarial panel found the claim transfer decided from a snapshot and
-- then wrote unconditionally. Two seats reached the same defect from opposite
-- directions:
--
--   a. a squatter looping signIn while the mailbox owner completed a transfer
--      kept a live, refreshable session on the now-proven account (8/8 runs).
--      revoke only touches rows that exist when its UPDATE runs, and signIn
--      reads the password hash and inserts its session in a separate
--      transaction, so the session landed after the revoke.
--   b. a magic-link completion overlapping a verification retired a password
--      that had *already* been proven, because the "already verified, nothing to
--      transfer" test read a stale snapshot.
--
-- Reordering the application calls fixes neither: whichever order is chosen, the
-- two transactions still interleave. The fix is a lock discipline on the user
-- row, shared by the login path and the transfer, plus a claim that decides from
-- the row it is writing rather than from an earlier read.

-- ---------------------------------------------------------------------------
-- 1. Login takes the user row lock before trusting the password hash
-- ---------------------------------------------------------------------------

-- VOLATILE because it now locks: a STABLE function may run in a snapshot where
-- FOR UPDATE is not permitted. The lock is held for the caller's transaction,
-- which also inserts the session, so a concurrent transfer either waits and then
-- revokes that session, or wins and leaves a retired hash for signIn to reject.
DROP FUNCTION IF EXISTS lookup_password_hash_for_login(text);
CREATE OR REPLACE FUNCTION lookup_password_hash_for_login(p_email text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
BEGIN
  IF current_app_user() IS NOT NULL THEN
    RAISE EXCEPTION 'password hash lookup is login-only'
      USING ERRCODE = '42501';
  END IF;
  SELECT password_hash INTO v_hash
    FROM users
   WHERE lower(email) = lower(p_email)
     FOR UPDATE;
  RETURN v_hash;
END;
$$;
REVOKE ALL ON FUNCTION lookup_password_hash_for_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_password_hash_for_login(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_password_hash_for_login(text) TO app_service;

-- ---------------------------------------------------------------------------
-- 2. The transfer decides from the row it writes
-- ---------------------------------------------------------------------------

-- Also drops p_keep_session_token_hash. It only existed because the caller
-- issued the prover's session *before* transferring and then had to exempt it;
-- now the transfer runs first and there is nothing to keep alive. Keeping the
-- parameter would leave a way to exempt an arbitrary session from revocation.
DROP FUNCTION IF EXISTS claim_unverified_account(text, bigint, text, text);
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

  -- Serializes against the login path (1) and against a second transfer.
  PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The guard is in the UPDATE, not in an earlier SELECT. A proven account keeps
  -- its password: the row either still says unproven at write time, or nothing
  -- happens. Returning false rather than raising matters, because two honest
  -- completions racing is not an error -- the loser simply signs in.
  --
  -- The username claim is released with the account. Inheriting the previous
  -- holder's handle left the mailbox owner stuck as "squatter" with no rename,
  -- which made the recovery path this wave advertises unusable: claimUsername
  -- refuses once username_claimed_at is set. pending-* is not a claimable
  -- username, so it cannot collide with a real claim.
  UPDATE users
     SET email_verified_at = p_at,
         password_hash = p_dead_password_hash,
         username = 'pending-' || right(p_user_id, 12),
         username_claimed_at = NULL
   WHERE id = p_user_id
     AND email_verified_at IS NULL
  RETURNING id INTO v_claimed;

  IF v_claimed IS NULL THEN
    RETURN false;
  END IF;

  -- Every session, with no exemption: the caller has not issued its own yet.
  UPDATE sessions
     SET revoked_at = p_at
   WHERE user_id = p_user_id
     AND revoked_at IS NULL;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION claim_unverified_account(text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_unverified_account(text, bigint, text) TO app_service;

-- ---------------------------------------------------------------------------
-- 3. Privilege flags are not writable by the untrusted role
-- ---------------------------------------------------------------------------

-- The 0015 trigger existed because INSERT on users is table-level and column
-- grants drift -- and then it guarded exactly one column. app_user could insert
-- a row with is_platform_admin = true and issue itself a session for it, which
-- is not the documented "impersonate an existing user" residual: it mints a new
-- administrator without knowing any existing id.
--
-- Seeded administrators now go through set_user_platform_flags below.
CREATE OR REPLACE FUNCTION users_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF session_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.email_verified_at := NULL;
      NEW.is_platform_admin := false;
      NEW.is_jam_host := false;
    ELSE
      NEW.email_verified_at := OLD.email_verified_at;
      NEW.is_platform_admin := OLD.is_platform_admin;
      NEW.is_jam_host := OLD.is_jam_host;
    END IF;
  END IF;
  -- Mailbox proof is a claim on one specific address, so it does not survive an
  -- address change: otherwise the proof is portable and a future "edit your
  -- email" feature silently hands it to a new mailbox.
  IF TG_OP = 'UPDATE' AND NEW.email IS DISTINCT FROM OLD.email THEN
    NEW.email_verified_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS users_guard_trusted_columns_trg ON users;
CREATE TRIGGER users_guard_trusted_columns_trg
  BEFORE INSERT OR UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_guard_trusted_columns();

CREATE OR REPLACE FUNCTION set_user_platform_flags(
  p_user_id text,
  p_is_platform_admin boolean,
  p_is_jam_host boolean
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'setting platform flags requires app_service'
      USING ERRCODE = '42501';
  END IF;
  UPDATE users
     SET is_platform_admin = p_is_platform_admin,
         is_jam_host = p_is_jam_host
   WHERE id = p_user_id;
END;
$$;
REVOKE ALL ON FUNCTION set_user_platform_flags(text, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_user_platform_flags(text, boolean, boolean) TO app_service;

-- ---------------------------------------------------------------------------
-- 4. Grants trimmed to what the call graph actually uses
-- ---------------------------------------------------------------------------

-- app_service held table-level UPDATE on sessions, so it could un-revoke a
-- signed-out session and stamp it as stepped up. The 0016 trigger does not stop
-- it: that trigger tests session_user = 'app_user'. The only trusted write this
-- role needs on sessions is the step-up stamp.
REVOKE UPDATE ON sessions FROM app_service;
GRANT UPDATE (reauthenticated_at) ON sessions TO app_service;

-- Nothing in the server deletes either table; both grants are inherited from the
-- blanket DML in 0002.
REVOKE DELETE ON users FROM app_user;
REVOKE DELETE ON refresh_tokens FROM app_user;

-- Verification now consumes its token and records the proof in one transaction,
-- so the trusted role needs the consume DEFINER that 0015 trimmed away.
GRANT EXECUTE ON FUNCTION consume_magic_link_token(text, bigint) TO app_service;
