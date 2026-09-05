-- Wave 2, round 15. Four corrections a reviewer earned by probing the live catalog
-- rather than reading the migrations: a guard that wrote the columns it exists to
-- preserve, two copies of a key formula I had claimed were one, a grant nothing uses,
-- and a credential the transfer left lying around.

-- ---------------------------------------------------------------------------
-- 1. The guard preserves privilege flags on UPDATE instead of clearing them
-- ---------------------------------------------------------------------------

-- 0019 restored these two from OLD on UPDATE and forced them false on INSERT, which is
-- the correct shape. 0022 rewrote the function to add the transfer columns and moved the
-- flag assignment below the INSERT/UPDATE split, so every app_user UPDATE started writing
-- false into both. The column grants already refuse an explicit escalation
-- (`SET is_platform_admin = true` is `permission denied`), so this never let anyone climb
-- — it silently demoted.
--
-- The path that reaches it is ordinary, not hostile: claimUsername is the only app_user
-- UPDATE on users, so an operator who grants jam-host to someone who has not finished
-- onboarding loses that flag the moment they claim their handle. The hostile version needs
-- app_user credentials plus a forged app.user_id, and a party holding both already has the
-- recorded issue_session GUC residual, which is strictly worse than demoting an admin.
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
      -- A row app_user creates is never privileged. set_user_platform_flags is the only
      -- writer, and it is app_service.
      NEW.is_platform_admin := false;
      NEW.is_jam_host := false;
    ELSE
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        NEW.email_verified_at := NULL;
      ELSE
        NEW.email_verified_at := OLD.email_verified_at;
      END IF;
      NEW.transferred_at := OLD.transferred_at;
      NEW.transferred_xid := OLD.transferred_xid;
      -- Preserved, not cleared. Every trusted column on this table follows the same rule
      -- on UPDATE: whatever app_user submitted is discarded and OLD wins.
      NEW.is_platform_admin := OLD.is_platform_admin;
      NEW.is_jam_host := OLD.is_jam_host;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. One formula for the address key, as claimed
-- ---------------------------------------------------------------------------

-- 0023 added lock_email_key and pointed createLocalUser at it, and I wrote in the notes
-- that the derivation now lived in one place instead of three. A reviewer read the catalog
-- and found the other two bodies still carrying the literal expression from 0021. The
-- three keys agree today — their pin proves that much — so this closes the drift risk I
-- had already claimed was closed, and nothing else.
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

  PERFORM lock_email_key(p_email);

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
  -- Same key as adopt_user_email and createLocalUser, so no two of them can both decide
  -- the address is free.
  PERFORM lock_email_key(p_email);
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

-- ---------------------------------------------------------------------------
-- 3. The transfer retires the refresh rows it orphans
-- ---------------------------------------------------------------------------

-- Hygiene, not a hole: consume_refresh_token re-reads the parent session and refuses a
-- revoked one, so these rows were already unusable — a reviewer walked the hostile
-- transfer and got UNAUTHORIZED from every one of them. Leaving them unconsumed means the
-- table says "live credential" about a credential that is not, which is the kind of thing
-- a later reader believes.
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

  -- Consumed rather than deleted: the refresh_tokens trigger makes consumed_at one-way, so
  -- this is the one honest way to say "spent" about a row, and reuse detection keeps
  -- reading a history rather than a hole.
  UPDATE refresh_tokens r
     SET consumed_at = p_at
    FROM sessions s
   WHERE r.session_id = s.id
     AND s.user_id = p_user_id
     AND r.consumed_at IS NULL;

  -- The credential that was missed. Without this the previous holder's provider
  -- sign-in still resolves identity-first into the transferred account.
  DELETE FROM oauth_identities WHERE user_id = p_user_id;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION claim_unverified_account(text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_unverified_account(text, bigint, text) TO app_service;

-- ---------------------------------------------------------------------------
-- 4. A grant nothing uses
-- ---------------------------------------------------------------------------

-- 0013 handed app_user table-level DELETE on both, and neither table has a DELETE policy,
-- so every attempt reports DELETE 0 under FORCE ROW LEVEL SECURITY. The danger is not
-- today, it is the day someone adds a DELETE policy for a legitimate reason and discovers
-- the grant was already there — the same shape as the 0017 cleanup.
REVOKE DELETE ON join_requests FROM app_user;
REVOKE DELETE ON project_join_links FROM app_user;
