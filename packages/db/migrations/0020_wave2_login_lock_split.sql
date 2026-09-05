-- Wave 2, fix round 11.
--
-- Round 9 fixed the transfer race by making the login lookup take FOR UPDATE, so
-- that the transaction which reads the password hash is the one that inserts the
-- session. That is the right serialization and the wrong place for it: the same
-- transaction then runs scrypt, which is deliberately slow, while holding a lock
-- on the user row. A reviewer showed the consequence — the squatter who could
-- previously keep a live session can instead keep the row, and the mailbox owner's
-- transfer waits behind every sign-in attempt. Denial of service replacing account
-- takeover is an improvement, not a fix.
--
-- Split into: read without a lock, verify outside any lock, then lock and confirm
-- the hash has not changed before issuing. The verification cost moves out of the
-- critical section, and a transfer that commits while scrypt is running is caught
-- by the re-read rather than ignored.

-- ---------------------------------------------------------------------------
-- 1. The unlocked read, back to STABLE
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS lookup_password_hash_for_login(text);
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
REVOKE ALL ON FUNCTION lookup_password_hash_for_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_password_hash_for_login(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_password_hash_for_login(text) TO app_service;

-- ---------------------------------------------------------------------------
-- 2. The lock, taken after verification and held only to issue
-- ---------------------------------------------------------------------------

-- Returns the hash as it stands under the lock. The caller compares it with the
-- one it verified against and refuses if they differ, which is what makes a
-- transfer committing mid-scrypt visible instead of silently overtaken.
CREATE OR REPLACE FUNCTION lock_user_password_hash(p_user_id text)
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
    RAISE EXCEPTION 'login lock is login-only'
      USING ERRCODE = '42501';
  END IF;
  SELECT password_hash INTO v_hash FROM users WHERE id = p_user_id FOR UPDATE;
  RETURN v_hash;
END;
$$;
REVOKE ALL ON FUNCTION lock_user_password_hash(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_user_password_hash(text) TO app_user;
GRANT EXECUTE ON FUNCTION lock_user_password_hash(text) TO app_service;

-- ---------------------------------------------------------------------------
-- 3. Every session insert serializes against a transfer
-- ---------------------------------------------------------------------------

-- The login path was not the only one that inserts a session for a user who might
-- be mid-transfer: OAuth and magic-link completion both issue in their own
-- transaction, and neither took the user row. A reviewer reproduced the original
-- shape there (a session landing after the revoke) once an identity row existed.
--
-- Putting the lock inside issue_session covers every route through one door,
-- including future ones. Lock order stays users -> sessions, matching
-- claim_unverified_account, so this does not introduce a cycle.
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
  -- Unchanged from 0015, deliberately: a session may only be minted for the current
  -- actor, with no exemption for an unset GUC. A reviewer probed this directly, so
  -- the strictness is load-bearing and is not relaxed to make the lock convenient.
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'sessions may only be issued for the current actor'
      USING ERRCODE = '42501';
  END IF;
  -- New: serialize against a claim transfer. Lock order stays users -> sessions,
  -- matching claim_unverified_account, so this adds no cycle.
  PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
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

-- ---------------------------------------------------------------------------
-- 4. Adopting a provider address onto a synthetic one
-- ---------------------------------------------------------------------------

-- A GitHub-first user whose provider email is private is given an unroutable
-- synthetic address. Until now that account could never acquire a real one, so the
-- user's later magic-link sign-in created a second account they could not attach
-- GitHub to and could not prove. Two reviewers reported that split as a person who
-- cannot be made whole.
--
-- Trusted, because two writes have to land together: the users trigger nulls
-- email_verified_at whenever the address changes (deliberately — proof is a claim on
-- one specific address), so adopting through the actor role would leave the account
-- unproven and unable to sign in with the very address it now holds.
--
-- Both guards are in the function rather than in the caller. The placeholder test
-- stops a provider from renaming an account that already holds a real address, and
-- the collision test refuses to touch an address another account holds — that is the
-- merge problem, which this does not pretend to solve. A concurrent insert of the
-- same address loses to users_email_lower_idx and the adoption is simply skipped.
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

  SELECT email INTO v_current FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_current NOT LIKE '%@placeholder.invalid' THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1 FROM users WHERE lower(email) = lower(p_email) AND id <> p_user_id
  ) THEN
    RETURN false;
  END IF;

  -- Two statements, not one, and the reason is the trigger: users_guard_trusted_columns
  -- clears email_verified_at whenever the address changes, for every role including
  -- this one, because proof is a claim about one specific mailbox. A single UPDATE
  -- setting both therefore commits the address with the proof stripped, which is how
  -- the first cut of this function behaved — the account moved to an address it could
  -- not then prove, and the returned object disagreed with the row.
  --
  -- The second UPDATE does not re-trigger the clear, because the address no longer
  -- changes. Same function, same transaction, so nothing observes the gap.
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
