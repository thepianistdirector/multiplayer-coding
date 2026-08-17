-- Wave 1 RLS hardening: tenant backstop for app_user (NOSUPERUSER, NOBYPASSRLS).
-- App-layer requireCap remains primary. This migration must not weaken
-- PUBLIC / UNLISTED / PRIVATE / ORG-04 read paths that already work.
--
-- TODO: app_user LOGIN password is still the local-dev literal set in
-- 0002_rls.sql ('app_user'). Moving it to an env-driven secret is not
-- done here — changing it in-place would break existing local containers
-- and APP_DATABASE_URL defaults. Rotate only with a coordinated reset.

-- ---------------------------------------------------------------------------
-- Helpers used by tightened membership policies (DEFINER so WITH CHECK
-- cannot be fooled by RLS-hidden sibling rows).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_project_owner(p_project_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM projects p
    WHERE p.id = p_project_id
      AND p.owner_user_id = current_app_user()
  );
$$;

CREATE OR REPLACE FUNCTION is_public_active_project(p_project_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM projects p
    WHERE p.id = p_project_id
      AND p.visibility = 'PUBLIC'
      AND p.status <> 'DRAFT'
  );
$$;

CREATE OR REPLACE FUNCTION has_matching_project_invite(p_project_id text, p_role text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM invites i
    JOIN users u ON u.email = i.email
    WHERE i.project_id = p_project_id
      AND u.id = current_app_user()
      AND (i.role = p_role OR p_role = 'MEMBER')
  );
$$;

CREATE OR REPLACE FUNCTION org_has_no_members(p_org_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM org_members WHERE organization_id = p_org_id
  );
$$;

CREATE OR REPLACE FUNCTION is_platform_admin() RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user() AND u.is_platform_admin
  );
$$;

-- ---------------------------------------------------------------------------
-- 1. Membership self-insert: drop the 0003 "user_id = current_app_user() OR
--    is_*_member" policies that let anyone join any tenant as any role.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS project_members_insert ON project_members;
CREATE POLICY project_members_insert ON project_members FOR INSERT WITH CHECK (
  (
    user_id = current_app_user()
    AND role = 'OWNER'
    AND is_project_owner(project_id)
  )
  OR (
    user_id = current_app_user()
    AND role = 'MEMBER'
    AND is_public_active_project(project_id)
  )
  OR (
    user_id = current_app_user()
    AND role <> 'OWNER'
    AND has_matching_project_invite(project_id, role)
  )
  OR (
    is_project_member(project_id)
    AND NOT (user_id = current_app_user() AND role = 'OWNER')
  )
);

DROP POLICY IF EXISTS org_members_insert ON org_members;
CREATE POLICY org_members_insert ON org_members FOR INSERT WITH CHECK (
  (
    user_id = current_app_user()
    AND role = 'ORG_OWNER'
    AND org_has_no_members(organization_id)
  )
  OR (
    is_org_member(organization_id)
    AND NOT (user_id = current_app_user() AND role = 'ORG_OWNER')
  )
);

-- ---------------------------------------------------------------------------
-- 2. invalidate_pledge_revision: membership check; not PUBLIC-executable.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION invalidate_pledge_revision(
  p_pledge_id text,
  p_status text,
  p_revoked_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  proj text;
BEGIN
  SELECT project_id INTO proj FROM pledges WHERE id = p_pledge_id;
  IF proj IS NULL THEN
    RAISE EXCEPTION 'pledge not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT is_project_member(proj) THEN
    RAISE EXCEPTION 'not a project member' USING ERRCODE = '42501';
  END IF;
  UPDATE pledges SET status = p_status WHERE id = p_pledge_id;
  UPDATE leases
     SET revoked_at = p_revoked_at
   WHERE pledge_id = p_pledge_id
     AND claimed_at IS NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3 / 4. Login hash is login-only (empty GUC). Profile lookups omit
-- password_hash. lock_project_build_slot_quota requires membership.
-- ---------------------------------------------------------------------------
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
  RETURN (SELECT password_hash FROM users WHERE email = p_email);
END;
$$;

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
  created_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at
  FROM users u
  WHERE u.email = p_email
$$;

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
  created_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at
  FROM sessions s
  JOIN users u ON u.id = s.user_id
  WHERE s.token = p_token
    AND s.expires_at > p_now
$$;

CREATE OR REPLACE FUNCTION lock_project_build_slot_quota(p_project_id text)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  IF NOT is_project_member(p_project_id) THEN
    RAISE EXCEPTION 'not a project member' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM build_slots WHERE project_id = p_project_id FOR UPDATE;
  SELECT count(*)::integer INTO n
  FROM build_slots
  WHERE project_id = p_project_id
    AND status IN ('ACTIVE', 'PAUSED', 'IN_REVIEW');
  RETURN n;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. users: hide password_hash (and other secrets) from app_user SELECT.
-- Actual non-secret columns from 0001_schema.sql / packages/db schema.
-- ---------------------------------------------------------------------------
REVOKE SELECT ON users FROM app_user;
GRANT SELECT (
  id, email, username, display_name, bio, locale,
  created_at, is_platform_admin, is_jam_host
) ON users TO app_user;

REVOKE UPDATE ON users FROM app_user;
GRANT UPDATE (username, display_name, bio, locale) ON users TO app_user;

-- ---------------------------------------------------------------------------
-- 5. entitlement_grants: scoped SELECT; writes are platform-admin or DEFINER.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS entitlement_grants_select ON entitlement_grants;
CREATE POLICY entitlement_grants_select ON entitlement_grants FOR SELECT USING (
  is_platform_admin()
  OR (subject_type = 'user' AND subject_id = current_app_user())
  OR (subject_type = 'project' AND can_view_project(subject_id))
  OR (subject_type = 'organization' AND is_org_member(subject_id))
);

DROP POLICY IF EXISTS entitlement_grants_insert ON entitlement_grants;
CREATE POLICY entitlement_grants_insert ON entitlement_grants FOR INSERT WITH CHECK (
  is_platform_admin()
);

DROP POLICY IF EXISTS entitlement_grants_update ON entitlement_grants;
CREATE POLICY entitlement_grants_update ON entitlement_grants FOR UPDATE USING (
  is_platform_admin()
) WITH CHECK (
  is_platform_admin()
);

DROP POLICY IF EXISTS entitlement_grants_delete ON entitlement_grants;
CREATE POLICY entitlement_grants_delete ON entitlement_grants FOR DELETE USING (
  is_platform_admin()
);

CREATE OR REPLACE FUNCTION insert_entitlement_grant(
  p_id text,
  p_source text,
  p_plan_key text,
  p_key text,
  p_value jsonb,
  p_subject_type text,
  p_subject_id text,
  p_starts_at bigint,
  p_expires_at bigint,
  p_priority integer
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO entitlement_grants (
    id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
  ) VALUES (
    p_id, p_source, p_plan_key, p_key, p_value, p_subject_type, p_subject_id,
    p_starts_at, p_expires_at, p_priority
  );
END;
$$;

CREATE OR REPLACE FUNCTION expire_entitlement_grants(
  p_id_prefix text,
  p_subject_type text,
  p_subject_id text,
  p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE entitlement_grants
     SET expires_at = p_expires_at
   WHERE starts_with(id, p_id_prefix)
     AND subject_type = p_subject_type
     AND subject_id = p_subject_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Runner/lease-bound DEFINER writers (no GUC elevation to project owner).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION runner_run_is_writable(p_run_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM leases
    WHERE run_id = p_run_id
      AND claimed_at IS NOT NULL
      AND revoked_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION runner_require_writable_run(p_run_id text) RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT runner_run_is_writable(p_run_id) THEN
    RAISE EXCEPTION 'runner write denied' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_run_status(p_run_id text, p_status text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id);
  UPDATE runs SET status = p_status WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_run_checkpoint(p_run_id text, p_checkpoint text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id);
  UPDATE runs SET checkpoint = p_checkpoint WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_run_branch(p_run_id text, p_branch text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id);
  UPDATE runs SET branch = p_branch WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_complete_run(
  p_run_id text,
  p_pull_request_id text,
  p_status text
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id);
  UPDATE runs
     SET pull_request_id = p_pull_request_id, status = p_status
   WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_append_run_event(
  p_id text,
  p_run_id text,
  p_type text,
  p_body text,
  p_created_at bigint
) RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_seq integer;
BEGIN
  PERFORM runner_require_writable_run(p_run_id);
  PERFORM 1 FROM runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT COALESCE(MAX(seq), 0) + 1 INTO next_seq FROM run_events WHERE run_id = p_run_id;
  INSERT INTO run_events (id, run_id, seq, type, body, created_at)
  VALUES (p_id, p_run_id, next_seq, p_type, p_body, p_created_at);
  RETURN next_seq;
END;
$$;

CREATE OR REPLACE FUNCTION runner_insert_pull(
  p_run_id text,
  p_id text,
  p_project_id text,
  p_number bigint,
  p_title text,
  p_draft boolean,
  p_state text,
  p_html_url text
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id);
  IF NOT EXISTS (
    SELECT 1 FROM runs r WHERE r.id = p_run_id AND r.project_id = p_project_id
  ) THEN
    RAISE EXCEPTION 'runner write denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO pulls (id, project_id, number, title, draft, state, html_url)
  VALUES (p_id, p_project_id, p_number, p_title, p_draft, p_state, p_html_url);
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_pledge_status(p_pledge_id text, p_status text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM runs r
    JOIN leases l ON l.run_id = r.id
    WHERE r.pledge_id = p_pledge_id
      AND l.claimed_at IS NOT NULL
      AND l.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'runner write denied' USING ERRCODE = '42501';
  END IF;
  UPDATE pledges SET status = p_status WHERE id = p_pledge_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'pledge not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_task_status(p_task_id text, p_status text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM runs r
    JOIN leases l ON l.run_id = r.id
    WHERE r.task_id = p_task_id
      AND l.claimed_at IS NOT NULL
      AND l.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'runner write denied' USING ERRCODE = '42501';
  END IF;
  UPDATE tasks SET status = p_status WHERE id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_insert_notification(
  p_run_id text,
  p_id text,
  p_user_id text,
  p_title text,
  p_body text,
  p_created_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RETURN;
  END IF;
  PERFORM runner_require_writable_run(p_run_id);
  INSERT INTO notifications (id, user_id, title, body, read, created_at)
  VALUES (p_id, p_user_id, p_title, p_body, false, p_created_at);
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. UNLISTED is member/invitee/platform-admin only — not org-enumerable.
--    is_org_member applies only to PRIVATE (ORG-04 project-row visibility).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION can_view_project(p_project_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM projects p
    WHERE p.id = p_project_id
      AND (
        (p.visibility = 'PUBLIC' AND p.status <> 'DRAFT')
        OR is_project_member(p.id)
        OR (
          p.visibility = 'PRIVATE'
          AND p.organization_id IS NOT NULL
          AND is_org_member(p.organization_id)
        )
        OR is_platform_admin()
        OR EXISTS (
          SELECT 1
          FROM invites i
          JOIN users u ON u.email = i.email
          WHERE i.project_id = p.id
            AND u.id = current_app_user()
        )
      )
  );
$$;

DROP POLICY IF EXISTS projects_select ON projects;
CREATE POLICY projects_select ON projects FOR SELECT USING (
  (visibility = 'PUBLIC' AND status <> 'DRAFT')
  OR is_project_member(id)
  OR (
    visibility = 'PRIVATE'
    AND organization_id IS NOT NULL
    AND is_org_member(organization_id)
  )
  OR is_platform_admin()
  OR EXISTS (
    SELECT 1
    FROM invites i
    JOIN users u ON u.email = i.email
    WHERE i.project_id = projects.id
      AND u.id = current_app_user()
  )
);

-- ---------------------------------------------------------------------------
-- 8. FORCE ROW LEVEL SECURITY on every TENANT_TABLES relation.
-- ---------------------------------------------------------------------------
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE org_members FORCE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
ALTER TABLE project_members FORCE ROW LEVEL SECURITY;
ALTER TABLE invites FORCE ROW LEVEL SECURITY;
ALTER TABLE follows FORCE ROW LEVEL SECURITY;
ALTER TABLE channels FORCE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
ALTER TABLE proposals FORCE ROW LEVEL SECURITY;
ALTER TABLE proposal_options FORCE ROW LEVEL SECURITY;
ALTER TABLE votes FORCE ROW LEVEL SECURITY;
ALTER TABLE proposal_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE task_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE build_slots FORCE ROW LEVEL SECURITY;
ALTER TABLE runners FORCE ROW LEVEL SECURITY;
ALTER TABLE pledges FORCE ROW LEVEL SECURITY;
ALTER TABLE manifests FORCE ROW LEVEL SECURITY;
ALTER TABLE leases FORCE ROW LEVEL SECURITY;
ALTER TABLE runs FORCE ROW LEVEL SECURITY;
ALTER TABLE run_events FORCE ROW LEVEL SECURITY;
ALTER TABLE pulls FORCE ROW LEVEL SECURITY;
ALTER TABLE repositories FORCE ROW LEVEL SECURITY;
ALTER TABLE releases FORCE ROW LEVEL SECURITY;
ALTER TABLE entitlement_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE credit_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE credit_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE jams FORCE ROW LEVEL SECURITY;
ALTER TABLE jam_tracks FORCE ROW LEVEL SECURITY;
ALTER TABLE jam_teams FORCE ROW LEVEL SECURITY;
ALTER TABLE jam_submissions FORCE ROW LEVEL SECURITY;
ALTER TABLE jam_scores FORCE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
ALTER TABLE emails FORCE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 11. One run per pledge (acceptPledge race). leases(pledge_id) is not unique:
--     TASK-02 invalidation tests keep an unclaimed + claimed lease on one pledge.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS runs_pledge_id_idx ON runs (pledge_id);

-- ---------------------------------------------------------------------------
-- 9. REVOKE EXECUTE FROM PUBLIC on every SECURITY DEFINER helper; grant
--    app_user only. Re-run after all CREATE OR REPLACE in this file.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO app_user', r.sig);
  END LOOP;
END
$$;
