-- Wave 1 DEFINER hardening: a SECURITY DEFINER function must be no more
-- powerful than a correctly-authorized normal query for the CURRENT actor,
-- plus explicit token-gated or app_service-role exceptions.
--
-- Residual (INHERENT, out of scope): a holder of raw app_user credentials
-- can impersonate any user by setting app.user_id. Do not "fix" that here.
-- Treat app_user / app_service passwords as server secrets. Planned real
-- fix is JWT / SET ROLE per request in a later wave.
--
-- TODO: app_service LOGIN password is the local-dev literal ('app_service'),
-- matching app_user in 0002. Rotate only with a coordinated reset.

-- ---------------------------------------------------------------------------
-- Privileged server role for trusted writes (billing webhook, applyPlan,
-- seed/signup grants, outbox notification drain). NOSUPERUSER NOBYPASSRLS.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_service') THEN
    CREATE ROLE app_service LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS
      PASSWORD 'app_service';
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_service', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO app_service;

GRANT SELECT, INSERT, UPDATE ON entitlement_grants TO app_service;
GRANT SELECT, INSERT, UPDATE ON webhook_deliveries TO app_service;
GRANT SELECT, INSERT ON notifications TO app_service;
GRANT SELECT, INSERT, UPDATE ON outbox TO app_service;
GRANT SELECT ON jams TO app_service;
GRANT SELECT ON jam_teams TO app_service;

DROP POLICY IF EXISTS entitlement_grants_service_select ON entitlement_grants;
CREATE POLICY entitlement_grants_service_select ON entitlement_grants
  FOR SELECT TO app_service USING (true);

DROP POLICY IF EXISTS entitlement_grants_service_insert ON entitlement_grants;
CREATE POLICY entitlement_grants_service_insert ON entitlement_grants
  FOR INSERT TO app_service WITH CHECK (true);

DROP POLICY IF EXISTS entitlement_grants_service_update ON entitlement_grants;
CREATE POLICY entitlement_grants_service_update ON entitlement_grants
  FOR UPDATE TO app_service USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS notifications_service_insert ON notifications;
CREATE POLICY notifications_service_insert ON notifications
  FOR INSERT TO app_service WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION can_read_project_content(p_project_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT can_view_project(p_project_id)
    AND (
      EXISTS (
        SELECT 1 FROM projects p
        WHERE p.id = p_project_id
          AND p.visibility = 'PUBLIC'
          AND p.status <> 'DRAFT'
      )
      OR is_project_member(p_project_id)
    );
$$;

CREATE OR REPLACE FUNCTION can_view_organization(p_org_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT is_org_member(p_org_id)
    OR is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM projects p
      WHERE p.organization_id = p_org_id
        AND can_view_project(p.id)
    );
$$;

CREATE OR REPLACE FUNCTION is_project_admin(p_project_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM project_members
    WHERE project_id = p_project_id
      AND user_id = current_app_user()
      AND role IN ('OWNER', 'ADMIN')
  );
$$;

-- ---------------------------------------------------------------------------
-- A. DEFINER reads: full row only when the current actor may see it.
--    Hidden-but-existing rows keep id + visibility (or project_id) so
--    app-layer PRIVATE_PROJECT vs NOT_FOUND codes stay intact.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION lookup_project_by_id(p_id text)
RETURNS SETOF projects
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.organization_id END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.owner_user_id END,
    p.slug,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.name END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.tagline END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.description_markdown END,
    p.visibility,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.kind END,
    p.status,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.license_spdx END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.cover_object_key END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.category ELSE 'tools' END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.created_at END,
    CASE WHEN can_view_project(p.id) OR session_user = 'app_service' THEN p.archived_at END
  FROM projects p
  WHERE p.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_project_by_slug(p_slug text)
RETURNS SETOF projects
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    CASE WHEN can_view_project(p.id) THEN p.organization_id END,
    CASE WHEN can_view_project(p.id) THEN p.owner_user_id END,
    p.slug,
    CASE WHEN can_view_project(p.id) THEN p.name END,
    CASE WHEN can_view_project(p.id) THEN p.tagline END,
    CASE WHEN can_view_project(p.id) THEN p.description_markdown END,
    p.visibility,
    CASE WHEN can_view_project(p.id) THEN p.kind END,
    p.status,
    CASE WHEN can_view_project(p.id) THEN p.license_spdx END,
    CASE WHEN can_view_project(p.id) THEN p.cover_object_key END,
    CASE WHEN can_view_project(p.id) THEN p.category ELSE 'tools' END,
    CASE WHEN can_view_project(p.id) THEN p.created_at END,
    CASE WHEN can_view_project(p.id) THEN p.archived_at END
  FROM projects p
  WHERE p.slug = p_slug
$$;

CREATE OR REPLACE FUNCTION lookup_organization_by_id(p_id text)
RETURNS SETOF organizations
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.*
  FROM organizations o
  WHERE o.id = p_id
    AND can_view_organization(o.id)
$$;

CREATE OR REPLACE FUNCTION lookup_organization_by_slug(p_slug text)
RETURNS SETOF organizations
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.*
  FROM organizations o
  WHERE o.slug = p_slug
    AND can_view_organization(o.id)
$$;

CREATE OR REPLACE FUNCTION lookup_channel_by_id(p_id text)
RETURNS SETOF channels
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.project_id,
    CASE WHEN can_read_project_content(c.project_id) THEN c.name END,
    CASE WHEN can_read_project_content(c.project_id) THEN c.topic END,
    CASE WHEN can_read_project_content(c.project_id) THEN c.kind END
  FROM channels c
  WHERE c.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_proposal_by_id(p_id text)
RETURNS SETOF proposals
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pr.id,
    pr.project_id,
    CASE WHEN can_read_project_content(pr.project_id) THEN pr.author_user_id END,
    CASE WHEN can_read_project_content(pr.project_id) THEN pr.title END,
    CASE WHEN can_read_project_content(pr.project_id) THEN pr.body END,
    CASE WHEN can_read_project_content(pr.project_id) THEN pr.status END,
    CASE WHEN can_read_project_content(pr.project_id) THEN pr.revision END,
    CASE WHEN can_read_project_content(pr.project_id) THEN pr.created_at END
  FROM proposals pr
  WHERE pr.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_task_by_id(p_id text)
RETURNS SETOF tasks
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id,
    t.project_id,
    CASE WHEN can_read_project_content(t.project_id) THEN t.title END,
    CASE WHEN can_read_project_content(t.project_id) THEN t.status END,
    CASE WHEN can_read_project_content(t.project_id) THEN t.revision END,
    CASE WHEN can_read_project_content(t.project_id) THEN t.revision_id END,
    CASE WHEN can_read_project_content(t.project_id) THEN t.revision_hash END,
    CASE WHEN can_read_project_content(t.project_id) THEN t.fields END,
    CASE WHEN can_read_project_content(t.project_id) THEN t.created_at END
  FROM tasks t
  WHERE t.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_build_slot_by_id(p_id text)
RETURNS SETOF build_slots
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.id,
    s.project_id,
    CASE WHEN can_read_project_content(s.project_id) THEN s.title END,
    CASE WHEN can_read_project_content(s.project_id) THEN s.status END,
    CASE WHEN can_read_project_content(s.project_id) THEN s.task_id END,
    CASE WHEN can_read_project_content(s.project_id) THEN s.created_at END
  FROM build_slots s
  WHERE s.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_run_by_id(p_id text)
RETURNS SETOF runs
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    r.project_id,
    CASE WHEN can_read_project_content(r.project_id) THEN r.task_id END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.pledge_id END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.runner_id END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.status END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.branch END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.pull_request_id END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.checkpoint END,
    CASE WHEN can_read_project_content(r.project_id) THEN r.created_at END
  FROM runs r
  WHERE r.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_pledge_by_id(p_id text)
RETURNS SETOF pledges
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pl.id,
    pl.project_id,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.task_id END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.task_revision_hash END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.runner_id END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.contributor_id END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.adapter END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.capability_label END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.max_duration_ms END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.max_attempts END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.auto_start END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.workspace_write END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.network_policy END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.status END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.signature END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.expires_at END,
    CASE WHEN can_read_project_content(pl.project_id) THEN pl.created_at END
  FROM pledges pl
  WHERE pl.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_pull_by_id(p_id text)
RETURNS SETOF pulls
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pu.id,
    pu.project_id,
    CASE WHEN can_read_project_content(pu.project_id) THEN pu.number END,
    CASE WHEN can_read_project_content(pu.project_id) THEN pu.title END,
    CASE WHEN can_read_project_content(pu.project_id) THEN pu.draft END,
    CASE WHEN can_read_project_content(pu.project_id) THEN pu.state END,
    CASE WHEN can_read_project_content(pu.project_id) THEN pu.html_url END
  FROM pulls pu
  WHERE pu.id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_runner_by_id(p_id text)
RETURNS SETOF runners
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.ownership END,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.owner_user_id END,
    r.project_id,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.name END,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.status END,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.public_key END,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.pairing_code_hash END,
    CASE WHEN (
      r.owner_user_id = current_app_user()
      OR (r.project_id IS NOT NULL AND can_read_project_content(r.project_id))
      OR is_platform_admin()
    ) THEN r.created_at END
  FROM runners r
  WHERE r.id = p_id
$$;

CREATE OR REPLACE FUNCTION load_entitlement_grants(p_subject_type text, p_subject_id text)
RETURNS SETOF entitlement_grants
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.*
  FROM entitlement_grants g
  WHERE g.subject_type = p_subject_type
    AND g.subject_id = p_subject_id
    AND (
      session_user = 'app_service'
      OR is_platform_admin()
      OR (p_subject_type = 'user' AND p_subject_id = current_app_user())
      OR (p_subject_type = 'project' AND can_view_project(p_subject_id))
      OR (p_subject_type = 'organization' AND is_org_member(p_subject_id))
    )
$$;

-- Quota number only (no grant rows) so grantBuilder can evaluate another
-- user's max_external_active_builder without reading their grant table.
CREATE OR REPLACE FUNCTION user_numeric_entitlement(p_user_id text, p_key text, p_now bigint)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH active AS (
    SELECT source, (value #>> '{}')::numeric AS n
    FROM entitlement_grants
    WHERE subject_type = 'user'
      AND subject_id = p_user_id
      AND key = p_key
      AND starts_at <= p_now
      AND (expires_at IS NULL OR expires_at > p_now)
      AND jsonb_typeof(value) = 'number'
  ),
  base AS (
    SELECT COALESCE(MAX(n), 0) AS n
    FROM active
    WHERE source NOT IN ('capacity_pass', 'build_jam', 'promotional')
  ),
  extra AS (
    SELECT COALESCE(SUM(n), 0) AS n
    FROM active
    WHERE source IN ('capacity_pass', 'build_jam', 'promotional')
  )
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM active) THEN NULL
    ELSE (SELECT n FROM base) + (SELECT n FROM extra)
  END
$$;

-- ---------------------------------------------------------------------------
-- Token-gated lease lookups (anon-callable; matching secret only).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION lookup_run_for_lease_token(p_token_hash text, p_runner_id text)
RETURNS SETOF runs
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.*
  FROM runs r
  JOIN leases l ON l.run_id = r.id
  WHERE l.token_hash = p_token_hash
    AND l.runner_id = p_runner_id
$$;

CREATE OR REPLACE FUNCTION lookup_run_by_lease_token_hash(p_token_hash text)
RETURNS SETOF runs
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.*
  FROM runs r
  JOIN leases l ON l.run_id = r.id
  WHERE l.token_hash = p_token_hash
$$;

CREATE OR REPLACE FUNCTION lookup_runner_for_lease_token(p_token_hash text, p_runner_id text)
RETURNS SETOF runners
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.*
  FROM runners r
  JOIN leases l ON l.runner_id = r.id
  WHERE l.token_hash = p_token_hash
    AND l.runner_id = p_runner_id
    AND r.id = p_runner_id
$$;

CREATE OR REPLACE FUNCTION lookup_project_owner_for_lease_token(p_token_hash text, p_runner_id text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.owner_user_id
  FROM leases l
  JOIN runs r ON r.id = l.run_id
  JOIN projects p ON p.id = r.project_id
  WHERE l.token_hash = p_token_hash
    AND l.runner_id = p_runner_id
$$;

-- ---------------------------------------------------------------------------
-- B. Drop app_user-callable entitlement writers. Trusted path is plain
--    INSERT/UPDATE as app_service (separate pool).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS insert_entitlement_grant(text, text, text, text, jsonb, text, text, bigint, bigint, integer);
DROP FUNCTION IF EXISTS expire_entitlement_grants(text, text, text, bigint);

-- ---------------------------------------------------------------------------
-- B. Runner writers: bind to the presented lease token hash, not merely
--    "a claimed lease exists for this run".
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS runner_run_is_writable(text);
DROP FUNCTION IF EXISTS runner_require_writable_run(text);
DROP FUNCTION IF EXISTS runner_set_run_status(text, text);
DROP FUNCTION IF EXISTS runner_set_run_checkpoint(text, text);
DROP FUNCTION IF EXISTS runner_set_run_branch(text, text);
DROP FUNCTION IF EXISTS runner_complete_run(text, text, text);
DROP FUNCTION IF EXISTS runner_append_run_event(text, text, text, text, bigint);
DROP FUNCTION IF EXISTS runner_insert_pull(text, text, text, bigint, text, boolean, text, text);
DROP FUNCTION IF EXISTS runner_set_pledge_status(text, text);
DROP FUNCTION IF EXISTS runner_set_task_status(text, text);
DROP FUNCTION IF EXISTS runner_insert_notification(text, text, text, text, text, bigint);

CREATE OR REPLACE FUNCTION runner_run_is_writable(p_run_id text, p_token_hash text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM leases
    WHERE run_id = p_run_id
      AND token_hash = p_token_hash
      AND claimed_at IS NOT NULL
      AND revoked_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION runner_require_writable_run(p_run_id text, p_token_hash text) RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_token_hash IS NULL OR btrim(p_token_hash) = '' OR NOT runner_run_is_writable(p_run_id, p_token_hash) THEN
    RAISE EXCEPTION 'runner write denied' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_run_status(p_run_id text, p_status text, p_token_hash text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
  UPDATE runs SET status = p_status WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_run_checkpoint(p_run_id text, p_checkpoint text, p_token_hash text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
  UPDATE runs SET checkpoint = p_checkpoint WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_run_branch(p_run_id text, p_branch text, p_token_hash text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
  UPDATE runs SET branch = p_branch WHERE id = p_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION runner_complete_run(
  p_run_id text,
  p_pull_request_id text,
  p_status text,
  p_token_hash text
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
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
  p_created_at bigint,
  p_token_hash text
) RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_seq integer;
BEGIN
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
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
  p_html_url text,
  p_token_hash text
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
  IF NOT EXISTS (
    SELECT 1 FROM runs r WHERE r.id = p_run_id AND r.project_id = p_project_id
  ) THEN
    RAISE EXCEPTION 'runner write denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO pulls (id, project_id, number, title, draft, state, html_url)
  VALUES (p_id, p_project_id, p_number, p_title, p_draft, p_state, p_html_url);
END;
$$;

CREATE OR REPLACE FUNCTION runner_set_pledge_status(p_pledge_id text, p_status text, p_token_hash text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_token_hash IS NULL OR btrim(p_token_hash) = '' OR NOT EXISTS (
    SELECT 1
    FROM runs r
    JOIN leases l ON l.run_id = r.id
    WHERE r.pledge_id = p_pledge_id
      AND l.token_hash = p_token_hash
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

CREATE OR REPLACE FUNCTION runner_set_task_status(p_task_id text, p_status text, p_token_hash text) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_token_hash IS NULL OR btrim(p_token_hash) = '' OR NOT EXISTS (
    SELECT 1
    FROM runs r
    JOIN leases l ON l.run_id = r.id
    WHERE r.task_id = p_task_id
      AND l.token_hash = p_token_hash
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
  p_created_at bigint,
  p_token_hash text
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
  PERFORM runner_require_writable_run(p_run_id, p_token_hash);
  INSERT INTO notifications (id, user_id, title, body, read, created_at)
  VALUES (p_id, p_user_id, p_title, p_body, false, p_created_at);
END;
$$;

-- ---------------------------------------------------------------------------
-- C. Capability-blind table writes: notifications, audit_log, role changes.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS notifications_insert ON notifications;
CREATE POLICY notifications_insert ON notifications FOR INSERT WITH CHECK (
  user_id = current_app_user()
);

CREATE OR REPLACE FUNCTION insert_user_notification(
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
  IF session_user = 'app_service' THEN
    NULL;
  ELSIF p_user_id = current_app_user() OR is_platform_admin() THEN
    NULL;
  ELSIF current_app_user() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM project_members a
    WHERE a.user_id = current_app_user()
      AND (
        EXISTS (
          SELECT 1
          FROM project_members t
          WHERE t.project_id = a.project_id
            AND t.user_id = p_user_id
        )
        OR EXISTS (
          SELECT 1
          FROM invites i
          JOIN users u ON u.email = i.email
          WHERE i.project_id = a.project_id
            AND u.id = p_user_id
        )
      )
  ) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'notification insert denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO notifications (id, user_id, title, body, read, created_at)
  VALUES (p_id, p_user_id, p_title, p_body, false, p_created_at);
END;
$$;

DROP POLICY IF EXISTS audit_log_insert ON audit_log;
CREATE POLICY audit_log_insert ON audit_log FOR INSERT WITH CHECK (
  current_app_user() IS NOT NULL
  OR current_user = 'app_service'
);

DROP POLICY IF EXISTS project_members_update ON project_members;
CREATE POLICY project_members_update ON project_members FOR UPDATE
USING (is_project_member(project_id))
WITH CHECK (
  is_project_admin(project_id)
  OR user_id = current_app_user()
);

CREATE OR REPLACE FUNCTION enforce_project_member_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- session_user is the connected role (DEFINER current_user is the owner).
  -- Superuser/service seed paths may rewrite roles; app_user may not self-promote.
  IF session_user = 'app_user'
     AND NEW.role IS DISTINCT FROM OLD.role
     AND NOT is_project_admin(NEW.project_id) THEN
    RAISE EXCEPTION 'role change requires owner or admin' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS project_members_role_guard ON project_members;
CREATE TRIGGER project_members_role_guard
  BEFORE UPDATE ON project_members
  FOR EACH ROW EXECUTE FUNCTION enforce_project_member_role_change();

-- ---------------------------------------------------------------------------
-- EXECUTE: never PUBLIC. app_user gets reader/token/runner helpers.
-- app_service gets notification insert (drain) only among new helpers.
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
  END LOOP;
END
$$;

GRANT EXECUTE ON FUNCTION can_read_project_content(text) TO app_user;
GRANT EXECUTE ON FUNCTION can_view_organization(text) TO app_user;
GRANT EXECUTE ON FUNCTION is_project_admin(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_project_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_project_by_id(text) TO app_service;
GRANT EXECUTE ON FUNCTION lookup_project_by_slug(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_organization_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_organization_by_slug(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_channel_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_proposal_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_task_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_build_slot_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_run_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_pledge_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_pull_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_runner_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION load_entitlement_grants(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION load_entitlement_grants(text, text) TO app_service;
GRANT EXECUTE ON FUNCTION user_numeric_entitlement(text, text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_run_for_lease_token(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_run_by_lease_token_hash(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_runner_for_lease_token(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_project_owner_for_lease_token(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_run_is_writable(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_require_writable_run(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_set_run_status(text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_set_run_checkpoint(text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_set_run_branch(text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_complete_run(text, text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_append_run_event(text, text, text, text, bigint, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_insert_pull(text, text, text, bigint, text, boolean, text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_set_pledge_status(text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_set_task_status(text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION runner_insert_notification(text, text, text, text, text, bigint, text) TO app_user;
GRANT EXECUTE ON FUNCTION insert_user_notification(text, text, text, text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION insert_user_notification(text, text, text, text, bigint) TO app_service;

-- ---------------------------------------------------------------------------
-- Membership deletes: a plain member may only remove their own row (leave).
-- Removing someone else requires project admin / org owner.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_org_owner(p_org_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM org_members m
    WHERE m.organization_id = p_org_id
      AND m.user_id = current_app_user()
      AND m.role = 'ORG_OWNER'
  );
$$;
REVOKE ALL ON FUNCTION is_org_owner(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_org_owner(text) TO app_user;

DROP POLICY IF EXISTS project_members_delete ON project_members;
CREATE POLICY project_members_delete ON project_members FOR DELETE
USING (user_id = current_app_user() OR is_project_admin(project_id));

DROP POLICY IF EXISTS org_members_delete ON org_members;
CREATE POLICY org_members_delete ON org_members FOR DELETE
USING (user_id = current_app_user() OR is_org_owner(organization_id));
