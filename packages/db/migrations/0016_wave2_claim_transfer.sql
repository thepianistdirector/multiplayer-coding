-- Wave 2 auth fix round 5.
--
-- Round 4 closed the OAuth sign-in route to the identity defect and left two
-- others open: magic-link completion signed the mailbox owner into an unproven
-- squat (and then marked the squat proven), and OAuth reauth linked a provider
-- identity on a bare email match. Same property, three doors. This migration
-- supplies the trusted operation the fixed application path needs, and closes
-- the two remaining routes to the step-up flag by moving from grant-shaped
-- defences to invariant-shaped ones.

-- ---------------------------------------------------------------------------
-- 1. Transferring an unproven account to whoever proves its address
-- ---------------------------------------------------------------------------

-- When somebody redeems a magic link for an address, they have proven control of
-- the mailbox. If the account holding that address never proved it, the proof
-- outranks the claim — but signing the prover in while the previous holder keeps
-- a password and live sessions leaves two parties inside one account. All three
-- effects therefore happen in one trusted statement: stamp the proof, revoke the
-- sessions that predate it, and retire the password.
--
-- The session issued for the prover moments earlier is exempt, by token hash.
CREATE OR REPLACE FUNCTION claim_unverified_account(
  p_user_id text,
  p_at bigint,
  p_keep_session_token_hash text,
  p_dead_password_hash text
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_verified bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'claiming an account requires app_service'
      USING ERRCODE = '42501';
  END IF;

  SELECT email_verified_at INTO v_verified FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Already proven: nothing to transfer, just keep the earliest proof.
  IF v_verified IS NOT NULL THEN
    RETURN;
  END IF;

  UPDATE sessions
     SET revoked_at = p_at
   WHERE user_id = p_user_id
     AND revoked_at IS NULL
     AND token <> p_keep_session_token_hash;

  UPDATE users
     SET email_verified_at = p_at,
         password_hash = p_dead_password_hash
   WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION claim_unverified_account(text, bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_unverified_account(text, bigint, text, text) TO app_service;

-- ---------------------------------------------------------------------------
-- 2. The step-up flag becomes an invariant, not a grant
-- ---------------------------------------------------------------------------

-- Two routes survived round 4, both found by re-attacking the property rather
-- than the mechanism:
--
--   a. `revoked_at` was writable in both directions, so a stamped session that
--      had been signed out could be un-revoked with its stamp intact.
--   b. the INSERT defence was a missing grant with nothing behind it, so
--      re-granting INSERT (a plausible future mistake) restored the original
--      bypass wholesale. `issue_session` could not help: it never runs when the
--      caller inserts directly.
--
-- A trigger covers every route at once, including ones not yet thought of, and
-- unlike a grant it cannot be undone by a GRANT.
CREATE OR REPLACE FUNCTION sessions_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF session_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      -- Untrusted writers never mint a session that is already stepped up.
      NEW.reauthenticated_at := NULL;
    ELSE
      NEW.reauthenticated_at := OLD.reauthenticated_at;
      -- Revocation is one-way. Resurrecting a signed-out session preserved its
      -- step-up stamp, which is "obtain a reauthenticated session" by another
      -- name.
      IF OLD.revoked_at IS NOT NULL THEN
        NEW.revoked_at := OLD.revoked_at;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sessions_guard_trusted_columns_trg ON sessions;
CREATE TRIGGER sessions_guard_trusted_columns_trg
  BEFORE INSERT OR UPDATE ON sessions
  FOR EACH ROW EXECUTE FUNCTION sessions_guard_trusted_columns();
