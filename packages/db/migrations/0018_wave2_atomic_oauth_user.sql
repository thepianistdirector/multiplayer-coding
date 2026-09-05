-- Wave 2, fix round 7.
-- Closes the remaining fail-unsafe cut in the OAuth sign-in path. Round 6 made a
-- failed identity link recoverable by recording mailbox proof first, but the proof
-- write itself is a separate service call after the user and session have already
-- committed. If it fails, the leftover row is an unverified address match, which
-- the verified-claim guard refuses, and that GitHub account cannot sign in again
-- until somebody completes a magic link to the address.
--
-- The account row and its mailbox proof therefore have to be inserted together.
-- app_service holds no INSERT on users (deliberately), and the 0015 trigger nulls
-- email_verified_at for app_user, so neither role can do this directly: it needs a
-- DEFINER.
--
-- Restricted to app_service, and NOT gated on a consumed OAuth state instead. A
-- state gate would look equivalent and be much weaker: any actor holding database
-- credentials completes an OAuth flow of their own, then calls this with the
-- victim's address and a verified stamp, which is the pre-registration takeover
-- the last three rounds were spent closing. app_service is a role an attacker with
-- app_user credentials does not have.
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
  INSERT INTO users (
    id, email, username, display_name, password_hash, bio, locale,
    is_platform_admin, is_jam_host, created_at, username_claimed_at,
    email_verified_at
  ) VALUES (
    p_id, p_email, p_username, p_display_name, p_password_hash, p_bio, p_locale,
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

-- Mailbox proof is a claim on one specific address. Preserving it across an
-- address change would make the proof portable, so a future "let users edit their
-- email" feature would silently hand a proven claim to a new mailbox. Nothing can
-- rewrite users.email today (app_user has no UPDATE on the column and no contract
-- method exposes it), which is exactly why this belongs in the trigger now rather
-- than in the review of whatever adds that feature.
CREATE OR REPLACE FUNCTION users_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF session_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.email_verified_at := NULL;
    ELSE
      NEW.email_verified_at := OLD.email_verified_at;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.email IS DISTINCT FROM OLD.email THEN
    NEW.email_verified_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
