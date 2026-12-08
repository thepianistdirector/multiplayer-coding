-- Wave 2, fix round 13, part 1: the seam family.
--
-- The round-12 panel reported five separate problems that all have one cause: an auth
-- completion decided, transferred, and then issued its session in a SECOND transaction.
-- A reviewer reproduced each of them with real interleavings.
--
--   * Two honest magic-link clicks (two tabs) — the later one transfers, the earlier one
--     then fails `issue_session` on a stale decision, having already consumed its token,
--     and the raise escaped as a raw SQLSTATE 42501 because only 55P03/40001/40P01 were
--     mapped.
--   * A `lock_timeout` between consume and `insert_unclaimed_user`: token burned, no
--     account, and the same link cannot be retried.
--   * A `lock_timeout` between the transfer and the session insert: the previous holder
--     is signed out, the mailbox owner has no session, and the token is spent.
--   * The `>` comparison on `users.transferred_at` only works because the transfer and
--     the issue are different transactions sharing one `Date.now()`, which also means two
--     completions starting in the same millisecond both pass.
--
-- I had written that the atomic consume+claim closed the burned-token class. It closed
-- exactly one seam of three, and the reviewer's table separates them correctly.
--
-- What kept issuance out of that transaction was a grant: `app_service` holds INSERT on
-- neither `sessions` nor `refresh_tokens`, and a comment of mine treated that as a
-- constraint to design around. It is the right restriction, so the DEFINER that already
-- writes the session now writes the refresh row too. No role gains a grant, and the whole
-- completion becomes one transaction.

DROP FUNCTION IF EXISTS issue_session(text, text, text, bigint, bigint, text, text, bigint);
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
BEGIN
  -- Unchanged since 0015 and probed as load-bearing by two reviewers: a session may only
  -- be minted for the current actor, with no exemption for an unset GUC.
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'sessions may only be issued for the current actor'
      USING ERRCODE = '42501';
  END IF;

  SELECT transferred_at INTO v_transferred_at
    FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user does not exist' USING ERRCODE = '23503';
  END IF;

  -- NULL is refused rather than treated as "no transfer". `v_transferred_at > NULL` is
  -- NULL, so the IF simply did not fire and a caller that omitted the argument walked
  -- past the fence — a reviewer demonstrated it at SQL level. Every caller passes a
  -- value; one that has made no earlier decision passes the instant it is issuing at.
  --
  -- 40001 (serialization_failure), not 42501: this is a lost race, not a permissions
  -- answer, and it is retryable. Raising it as 42501 meant the message reached the
  -- caller as a raw driver error on a path two honest users can reach.
  IF p_decided_at IS NULL
     OR (v_transferred_at IS NOT NULL AND v_transferred_at > p_decided_at) THEN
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

  -- The refresh row is written here so that a completion can mint a session inside the
  -- same transaction that consumed the token and transferred the account. app_service
  -- still holds no INSERT on either table; the DEFINER does the writing.
  INSERT INTO refresh_tokens (
    id, session_id, token_hash, created_at, expires_at, consumed_at
  ) VALUES (
    p_refresh_id, p_id, p_refresh_token_hash, p_created_at, p_refresh_expires_at, NULL
  );
END;
$$;
REVOKE ALL ON FUNCTION issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) TO app_user;
GRANT EXECUTE ON FUNCTION issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) TO app_service;

-- ---------------------------------------------------------------------------
-- transferred_at is a trusted column, and saying so is not the same as pinning it
-- ---------------------------------------------------------------------------

-- 0021 asserted in a comment that the guard trigger did not need to defend
-- transferred_at because app_user has no grant on it. A reviewer checked the catalog:
-- table-level INSERT covers every column, including one added later, so a forged INSERT
-- could set it. That is the lesson 0016 taught about revoked_at, and I did not apply it
-- to the column I added one round later.
CREATE OR REPLACE FUNCTION users_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF session_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.email_verified_at := NULL;
      NEW.transferred_at := NULL;
    ELSE
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        NEW.email_verified_at := NULL;
      ELSE
        NEW.email_verified_at := OLD.email_verified_at;
      END IF;
      NEW.transferred_at := OLD.transferred_at;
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
-- Future tables do not inherit full DML for app_user
-- ---------------------------------------------------------------------------

-- 0002 set a default ACL granting app_user arwd on every table created by postgres in
-- public. Every table since has needed an explicit REVOKE to be safe, and a reviewer
-- pointed out this is how the refresh_tokens hole was born: the table arrived with UPDATE
-- nobody chose to give it. Removing the default does not change any existing grant.
-- CURRENT_USER is the role that ran 0002 (named postgres locally, not on managed hosts such as Neon);
-- databases that already applied this file are unaffected by the wording change.
ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public REVOKE ALL ON TABLES FROM app_user;
