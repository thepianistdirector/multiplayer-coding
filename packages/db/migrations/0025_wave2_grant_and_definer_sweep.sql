-- Wave 2, round 17: finish the sweep 0017 started and 0024 continued, and close the
-- one DEFINER on the membership path that reads past the policy above it.
--
-- 1. app_user held UPDATE and DELETE on audit_log with no policy for either command.
-- FORCE RLS makes both affect zero rows today, so nothing depended on them, which is
-- exactly what makes them worth removing: a grant that nothing uses is a grant nobody
-- notices when a later migration adds the policy that arms it. A reviewer found these
-- by listing grants without matching policies — the same query that found the two
-- membership DELETE grants 0024 revoked.
--
-- The guarded append helper later in this migration replaces direct INSERT and
-- derives the actor and timestamp inside the database boundary.

REVOKE UPDATE, DELETE ON audit_log FROM app_user;

-- 2. lookup_join_request_by_id was a DEFINER with no caller check, so any holder of
-- app_user credentials could read any join request by id — the row text, the project it
-- names, and the requester — while join_requests_select hid that same row from them. Ids
-- are 16 random bytes, so this is not an enumerator; it is still a DEFINER stronger than
-- an authorized query for the current actor, which 0009 forbids.
--
-- The guard is join_requests_select's own predicate, and that choice matters. I declined
-- this last round on the reasoning that ORG_ADMIN and ORG_OWNER hold project.manage_roles
-- through org roles without being project members, so an is_project_admin guard would
-- lock legitimate deciders out. The reasoning was about the wrong statement:
-- join_requests_update already requires is_project_admin, so an org admin who is not a
-- project member cannot complete a decision today either — the UPDATE matches zero rows
-- and decideJoinRequest raises NOT_FOUND. This guard cannot cost anyone an outcome they
-- can currently reach; it only moves their NOT_FOUND one statement earlier.
--
-- That the app authorizes an org admin the RLS policy then refuses is a real
-- inconsistency, and it is not this migration's to fix: the capability model lives in
-- TypeScript, and restating it in SQL is Wave 3's authorization cleanup.

CREATE OR REPLACE FUNCTION lookup_join_request_by_id(p_id text)
RETURNS SETOF join_requests
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM join_requests
  WHERE id = p_id
    AND (
      session_user = 'app_service'
      OR user_id = current_app_user()
      OR is_project_admin(project_id)
    );
$$;

-- 3. Membership lifecycle tables keep only the mutations their application paths use.
-- invites DELETE had the same dormant-grant shape as audit_log and the two tables swept
-- in 0024. Join-link token hashes are credentials: members may list links and authorized
-- maintainers may revoke them, but no app_user statement may choose or rewrite a hash.

REVOKE DELETE ON invites FROM app_user;

CREATE OR REPLACE FUNCTION can_manage_project_invites(
  p_project_id text,
  p_actor_id text
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_actor_id IS NOT NULL
    AND p_actor_id = current_app_user()
    AND EXISTS (
      SELECT 1
      FROM projects p
      WHERE p.id = p_project_id
        AND (
          p.owner_user_id = p_actor_id
          OR EXISTS (
            SELECT 1
            FROM project_members pm
            WHERE pm.project_id = p.id
              AND pm.user_id = p_actor_id
              AND pm.role IN ('OWNER', 'ADMIN', 'MAINTAINER')
          )
          OR EXISTS (
            SELECT 1
            FROM org_members om
            WHERE om.organization_id = p.organization_id
              AND om.user_id = p_actor_id
              AND om.role IN ('ORG_OWNER', 'ORG_ADMIN')
          )
        )
    );
$$;
REVOKE ALL ON FUNCTION can_manage_project_invites(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_manage_project_invites(text, text) TO app_user;

CREATE OR REPLACE FUNCTION mint_project_join_link(
  p_id text,
  p_project_id text,
  p_token_hash text,
  p_actor_id text,
  p_created_at bigint,
  p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_actor_id IS DISTINCT FROM current_app_user()
     OR NOT can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE = '42501';
  END IF;
  IF p_expires_at <= p_created_at THEN
    RAISE EXCEPTION 'join-link expiry must follow creation' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM projects
    WHERE id = p_project_id AND visibility <> 'PRIVATE'
  ) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE = '42501';
  END IF;

  INSERT INTO project_join_links (
    id, project_id, token_hash, created_by_user_id, created_at, expires_at, revoked_at
  ) VALUES (
    p_id, p_project_id, p_token_hash, p_actor_id, p_created_at, p_expires_at, NULL
  );
END;
$$;

-- 7. Round-17 authority closure.  app_user keeps read access to the lifecycle
-- tables, but every security-relevant transition crosses one narrow function.
CREATE FUNCTION mint_project_join_link(
  p_id text,
  p_project_id text,
  p_actor_id text,
  p_created_at bigint,
  p_expires_at bigint
) RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_token text;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE = '42501';
  END IF;
  IF p_expires_at <= p_created_at THEN
    RAISE EXCEPTION 'join-link expiry must follow creation' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = p_project_id AND p.visibility <> 'PRIVATE'
  ) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE = '42501';
  END IF;

  v_token := 'pjl_' || pg_catalog.encode(public.gen_random_bytes(32), 'hex');
  INSERT INTO public.project_join_links (
    id, project_id, token_hash, created_by_user_id, created_at, expires_at, revoked_at
  ) VALUES (
    p_id,
    p_project_id,
    pg_catalog.encode(public.digest(v_token, 'sha256'), 'hex'),
    p_actor_id,
    p_created_at,
    p_expires_at,
    NULL
  );
  RETURN v_token;
END;
$$;
REVOKE ALL ON FUNCTION mint_project_join_link(text, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mint_project_join_link(text, text, text, bigint, bigint) TO app_user;

CREATE OR REPLACE FUNCTION revoke_project_join_link(
  p_id text,
  p_project_id text,
  p_actor_id text,
  p_revoked_at bigint
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link revoke denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.project_join_links l
   WHERE l.id = p_id AND l.project_id = p_project_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.project_join_links l
     SET revoked_at = p_revoked_at
   WHERE l.id = p_id AND l.project_id = p_project_id AND l.revoked_at IS NULL;
  RETURN true;
END;
$$;

REVOKE INSERT, UPDATE, DELETE ON project_join_links FROM app_user;
DROP POLICY IF EXISTS project_join_links_insert ON project_join_links;
DROP POLICY IF EXISTS project_join_links_update ON project_join_links;

CREATE OR REPLACE FUNCTION mint_project_invite(
  p_id text,
  p_project_id text,
  p_email text,
  p_role text,
  p_token text,
  p_actor_id text,
  p_created_at bigint,
  p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id)
     OR p_role NOT IN ('ADMIN', 'MAINTAINER', 'REVIEWER', 'BUILDER', 'MEMBER', 'OBSERVER', 'SPONSOR')
     OR p_expires_at <= p_created_at THEN
    RAISE EXCEPTION 'invite mint denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.invites (
    id, project_id, email, role, token, created_at, created_by_user_id,
    expires_at, accepted_at, accepted_by_user_id, revoked_at
  ) VALUES (
    p_id, p_project_id, pg_catalog.lower(p_email), p_role, p_token, p_created_at,
    p_actor_id, p_expires_at, NULL, NULL, NULL
  );
END;
$$;
REVOKE ALL ON FUNCTION mint_project_invite(text, text, text, text, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mint_project_invite(text, text, text, text, text, text, bigint, bigint) TO app_user;

CREATE OR REPLACE FUNCTION consume_project_invite(
  p_token text,
  p_user_id text,
  p_now bigint,
  p_member_created_at bigint
) RETURNS SETOF public.invites
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_invite public.invites%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_max numeric;
  v_used integer;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'invite user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_invite FROM public.invites i WHERE i.token = p_token FOR UPDATE;
  IF NOT FOUND
     OR v_invite.revoked_at IS NOT NULL
     OR v_invite.accepted_at IS NOT NULL
     OR v_invite.role = 'OWNER'
     OR COALESCE(v_invite.expires_at, v_invite.created_at + 604800000) <= v_now
     OR NOT EXISTS (
       SELECT 1 FROM public.users u
       WHERE u.id = p_user_id AND pg_catalog.lower(u.email) = pg_catalog.lower(v_invite.email)
     ) THEN
    RETURN;
  END IF;
  SELECT * INTO v_project FROM public.projects p
   WHERE p.id = v_invite.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status = 'ARCHIVED'
     OR (v_project.visibility = 'PUBLIC' AND v_project.status = 'DRAFT') THEN
    RETURN;
  END IF;
  IF v_invite.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')
     AND NOT EXISTS (
       SELECT 1 FROM public.project_members pm
       WHERE pm.project_id = v_invite.project_id AND pm.user_id = p_user_id
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.projects p
       WHERE p.id = v_invite.project_id AND p.owner_user_id = p_user_id
     ) THEN
    -- Different invites lock different invite rows. The user row is the shared
    -- serialization key that makes the cross-project quota count authoritative.
    PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
    v_max := COALESCE(
      public.user_numeric_entitlement(p_user_id, 'max_external_active_builder', v_now),
      3
    );
    v_used := public.external_unsponsored_builder_count(p_user_id);
    IF v_used >= v_max THEN
      RAISE EXCEPTION 'unsponsored active builder quota exceeded'
        USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
    END IF;
  END IF;
  INSERT INTO public.project_members (project_id, user_id, role, sponsored, created_at)
  VALUES (v_invite.project_id, p_user_id, v_invite.role, false, v_now)
  ON CONFLICT (project_id, user_id) DO NOTHING;
  UPDATE public.invites i
     SET accepted_at = v_now, accepted_by_user_id = p_user_id
   WHERE i.id = v_invite.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
   RETURNING * INTO v_invite;
  IF FOUND THEN RETURN NEXT v_invite; END IF;
END;
$$;
REVOKE ALL ON FUNCTION consume_project_invite(text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION consume_project_invite(text, text, bigint, bigint) TO app_user;

CREATE OR REPLACE FUNCTION revoke_project_invite(
  p_id text,
  p_actor_id text,
  p_now bigint
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project_id text;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'invite revoke timestamp required' USING ERRCODE = '22004';
  END IF;
  SELECT i.project_id INTO v_project_id FROM public.invites i WHERE i.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(v_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'invite revoke denied' USING ERRCODE = '42501';
  END IF;
  UPDATE public.invites i SET revoked_at = p_now
   WHERE i.id = p_id AND i.revoked_at IS NULL AND i.accepted_at IS NULL;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION revoke_project_invite(text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION revoke_project_invite(text, text, bigint) TO app_user;

REVOKE INSERT, UPDATE, DELETE ON invites FROM app_user;
DROP POLICY IF EXISTS invites_insert ON invites;
DROP POLICY IF EXISTS invites_update ON invites;
DROP POLICY IF EXISTS invites_update_invitee ON invites;

CREATE OR REPLACE FUNCTION can_manage_project_members(p_project_id text, p_actor_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p_actor_id IS NOT NULL
    AND p_actor_id = public.current_app_user()
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = p_project_id
        AND (
          p.owner_user_id = p_actor_id
          OR EXISTS (
            SELECT 1 FROM public.project_members pm
            WHERE pm.project_id = p.id AND pm.user_id = p_actor_id
              AND pm.role IN ('OWNER', 'ADMIN')
          )
          OR EXISTS (
            SELECT 1 FROM public.org_members om
            WHERE om.organization_id = p.organization_id AND om.user_id = p_actor_id
              AND om.role IN ('ORG_OWNER', 'ORG_ADMIN')
          )
        )
    );
$$;
REVOKE ALL ON FUNCTION can_manage_project_members(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_manage_project_members(text, text) TO app_user;

CREATE OR REPLACE FUNCTION insert_project_owner_membership(
  p_project_id text, p_user_id text, p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user()
     OR NOT EXISTS (
       SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND p.owner_user_id = p_user_id
     ) THEN
    RAISE EXCEPTION 'owner membership denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_project_id, p_user_id, 'OWNER', false, p_created_at);
END;
$$;
REVOKE ALL ON FUNCTION insert_project_owner_membership(text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION insert_project_owner_membership(text, text, bigint) TO app_user;

CREATE OR REPLACE FUNCTION join_project_community(
  p_project_id text, p_user_id text, p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_project public.projects%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'membership user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE = '42501';
  END IF;
  IF v_project.visibility = 'PRIVATE'
     AND v_project.owner_user_id <> p_user_id
     AND NOT public.has_matching_project_invite(p_project_id, 'MEMBER') THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE = '42501';
  END IF;
  IF v_project.visibility = 'UNLISTED' AND NOT public.can_view_project(p_project_id) THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE = '42501';
  END IF;
  IF v_project.visibility = 'PUBLIC' AND v_project.status = 'DRAFT' THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_project_id, p_user_id, 'MEMBER', false, v_now)
  ON CONFLICT (project_id, user_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION join_project_community(text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION join_project_community(text, text, bigint) TO app_user;

CREATE OR REPLACE FUNCTION can_sponsor_project_builder(p_project_id text, p_actor_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p_actor_id IS NOT NULL
    AND p_actor_id = public.current_app_user()
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = p_project_id
        AND (
          p.owner_user_id = p_actor_id
          OR EXISTS (
            SELECT 1 FROM public.org_members om
            WHERE om.organization_id = p.organization_id
              AND om.user_id = p_actor_id
              AND om.role = 'ORG_OWNER'
          )
        )
    );
$$;
REVOKE ALL ON FUNCTION can_sponsor_project_builder(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_sponsor_project_builder(text, text) TO app_user;

CREATE OR REPLACE FUNCTION project_numeric_entitlement(
  p_project_id text, p_key text, p_now bigint
) RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH project_ref AS (
    SELECT p.organization_id FROM public.projects p WHERE p.id = p_project_id
  ),
  active AS (
    SELECT g.source, (g.value #>> '{}')::numeric AS n
    FROM public.entitlement_grants g
    CROSS JOIN project_ref p
    WHERE g.key = p_key
      AND (
        (g.subject_type = 'project' AND g.subject_id = p_project_id)
        OR (g.subject_type = 'organization' AND g.subject_id = p.organization_id)
      )
      AND g.starts_at <= p_now
      AND (g.expires_at IS NULL OR g.expires_at > p_now)
      AND pg_catalog.jsonb_typeof(g.value) = 'number'
      AND (
        g.source <> 'build_jam'
        OR EXISTS (
          SELECT 1
          FROM public.jam_teams jt
          JOIN public.jams j ON j.id = jt.jam_id
          WHERE jt.project_id = p_project_id
            AND j.starts_at <= p_now
            AND j.ends_at >= p_now
        )
      )
  ),
  base AS (
    SELECT COALESCE(MAX(a.n), 0) AS n FROM active a
    WHERE a.source NOT IN ('capacity_pass', 'build_jam', 'promotional')
  ),
  extra AS (
    SELECT COALESCE(SUM(a.n), 0) AS n FROM active a
    WHERE a.source IN ('capacity_pass', 'build_jam', 'promotional')
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM active) THEN NULL
              ELSE (SELECT n FROM base) + (SELECT n FROM extra) END
$$;
REVOKE ALL ON FUNCTION project_numeric_entitlement(text, text, bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION grant_project_builder(
  p_project_id text, p_user_id text, p_actor_id text, p_sponsored boolean, p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_member public.project_members%ROWTYPE;
  v_max numeric;
  v_used integer;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_members(p_project_id, p_actor_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.projects p
        WHERE p.id = p_project_id AND p.archived_at IS NULL AND p.status <> 'ARCHIVED'
     )
     OR EXISTS (
       SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND p.owner_user_id = p_user_id
     ) THEN
    RAISE EXCEPTION 'builder grant denied' USING ERRCODE = '42501';
  END IF;
  IF p_sponsored AND NOT public.can_sponsor_project_builder(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'sponsored builder grant denied' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
  IF p_sponsored THEN
    IF NOT FOUND OR NOT (v_member.sponsored AND v_member.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')) THEN
      PERFORM 1 FROM public.projects p WHERE p.id = p_project_id FOR NO KEY UPDATE;
      SELECT * INTO v_member FROM public.project_members pm
       WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
      IF NOT FOUND OR NOT (v_member.sponsored AND v_member.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')) THEN
        v_max := COALESCE(public.project_numeric_entitlement(
          p_project_id, 'sponsored_builder_slots', v_now
        ), 0);
        SELECT count(*)::integer INTO v_used FROM public.project_members pm
         WHERE pm.project_id = p_project_id
           AND pm.sponsored = true
           AND pm.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER');
        IF v_used >= v_max THEN
          RAISE EXCEPTION 'sponsored builder quota exceeded'
            USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
        END IF;
      END IF;
    END IF;
  ELSIF NOT FOUND OR NOT (
    v_member.sponsored = false
    AND v_member.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')
  ) THEN
    PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
    SELECT * INTO v_member FROM public.project_members pm
     WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
    IF NOT FOUND OR NOT (
      v_member.sponsored = false
      AND v_member.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')
    ) THEN
      v_max := COALESCE(
        public.user_numeric_entitlement(p_user_id, 'max_external_active_builder', v_now),
        3
      );
      v_used := public.external_unsponsored_builder_count(p_user_id);
      IF v_used >= v_max THEN
        RAISE EXCEPTION 'unsponsored active builder quota exceeded'
          USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
      END IF;
    END IF;
  END IF;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_project_id, p_user_id, 'MEMBER', false, v_now)
  ON CONFLICT (project_id, user_id) DO NOTHING;
  UPDATE public.project_members pm SET role = 'BUILDER', sponsored = p_sponsored
   WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
END;
$$;
REVOKE ALL ON FUNCTION grant_project_builder(text, text, text, boolean, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION grant_project_builder(text, text, text, boolean, bigint) TO app_user;

CREATE OR REPLACE FUNCTION set_project_member_role_guarded(
  p_project_id text, p_user_id text, p_role text, p_actor_id text,
  p_session_token_hash text, p_now bigint, p_reauth_window bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_owner text;
  v_member public.project_members%ROWTYPE;
  v_max numeric;
  v_used integer;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_members(p_project_id, p_actor_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.projects p
        WHERE p.id = p_project_id AND p.archived_at IS NULL AND p.status <> 'ARCHIVED'
     )
     OR p_role NOT IN ('OWNER', 'ADMIN', 'MAINTAINER', 'REVIEWER', 'BUILDER', 'MEMBER', 'OBSERVER', 'SPONSOR')
     OR NOT EXISTS (
       SELECT 1 FROM public.sessions s
       WHERE s.user_id = p_actor_id AND s.token = p_session_token_hash
         AND s.revoked_at IS NULL AND s.expires_at > v_now
         AND s.reauthenticated_at IS NOT NULL
         AND s.reauthenticated_at > v_now - 600000
     ) THEN
    RAISE EXCEPTION 'member role denied' USING ERRCODE = '42501';
  END IF;
  SELECT p.owner_user_id INTO v_owner FROM public.projects p WHERE p.id = p_project_id;
  IF NOT FOUND OR (p_user_id = v_owner AND p_role <> 'OWNER')
     OR (p_user_id <> v_owner AND p_role = 'OWNER') THEN
    RAISE EXCEPTION 'member role denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
  IF FOUND
     AND p_role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')
     AND v_member.role NOT IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER') THEN
    IF v_member.sponsored THEN
      IF NOT public.can_sponsor_project_builder(p_project_id, p_actor_id) THEN
        RAISE EXCEPTION 'sponsored builder grant denied' USING ERRCODE = '42501';
      END IF;
      PERFORM 1 FROM public.projects p WHERE p.id = p_project_id FOR UPDATE;
      SELECT * INTO v_member FROM public.project_members pm
       WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
      IF v_member.role NOT IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER') THEN
        v_max := COALESCE(public.project_numeric_entitlement(
          p_project_id, 'sponsored_builder_slots', v_now
        ), 0);
        SELECT count(*)::integer INTO v_used FROM public.project_members pm
         WHERE pm.project_id = p_project_id
           AND pm.sponsored = true
           AND pm.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER');
        IF v_used >= v_max THEN
          RAISE EXCEPTION 'sponsored builder quota exceeded'
            USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
        END IF;
      END IF;
    ELSE
      PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR UPDATE;
      SELECT * INTO v_member FROM public.project_members pm
       WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
      IF v_member.role NOT IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER') THEN
        v_max := COALESCE(
          public.user_numeric_entitlement(p_user_id, 'max_external_active_builder', v_now),
          3
        );
        v_used := public.external_unsponsored_builder_count(p_user_id);
        IF v_used >= v_max THEN
          RAISE EXCEPTION 'unsponsored active builder quota exceeded'
            USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
        END IF;
      END IF;
    END IF;
  END IF;
  UPDATE public.project_members pm SET role = p_role
   WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION set_project_member_role_guarded(text, text, text, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_project_member_role_guarded(text, text, text, text, text, bigint, bigint) TO app_user;

CREATE OR REPLACE FUNCTION remove_project_member_guarded(
  p_project_id text, p_user_id text, p_actor_id text,
  p_session_token_hash text, p_now bigint, p_reauth_window bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR EXISTS (
       SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND p.owner_user_id = p_user_id
     ) THEN
    RAISE EXCEPTION 'member removal denied' USING ERRCODE = '42501';
  END IF;
  IF p_actor_id <> p_user_id AND (
    NOT public.can_manage_project_members(p_project_id, p_actor_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.user_id = p_actor_id AND s.token = p_session_token_hash
        AND s.revoked_at IS NULL AND s.expires_at > v_now
        AND s.reauthenticated_at IS NOT NULL
        AND s.reauthenticated_at > v_now - 600000
    )
  ) THEN
    RAISE EXCEPTION 'member removal denied' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.project_members pm
   WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION remove_project_member_guarded(text, text, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION remove_project_member_guarded(text, text, text, text, bigint, bigint) TO app_user;

CREATE OR REPLACE FUNCTION ensure_project_member_from_approval(
  p_project_id text, p_user_id text, p_actor_id text, p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_members(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join approval denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_project_id, p_user_id, 'MEMBER', false, p_created_at)
  ON CONFLICT (project_id, user_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION ensure_project_member_from_approval(text, text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ensure_project_member_from_approval(text, text, text, bigint) TO app_user;

REVOKE INSERT, UPDATE, DELETE ON project_members FROM app_user;
DROP POLICY IF EXISTS project_members_insert ON project_members;
DROP POLICY IF EXISTS project_members_update ON project_members;
DROP POLICY IF EXISTS project_members_delete ON project_members;

-- Lock and re-check join-link state before a request is inserted, matching the
-- direct join transition.
CREATE OR REPLACE FUNCTION insert_join_request_via_link(
  p_token_hash text, p_id text, p_user_id text, p_project_id text,
  p_message text, p_created_at bigint, p_now bigint
) RETURNS SETOF public.join_requests
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_existing public.join_requests%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_link.project_id IS DISTINCT FROM p_project_id
     OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= p_now THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id;
  IF NOT FOUND OR v_project.visibility = 'PRIVATE' OR v_project.archived_at IS NOT NULL
     OR v_project.status = 'ARCHIVED' THEN RETURN; END IF;
  SELECT * INTO v_existing FROM public.join_requests r
   WHERE r.project_id = p_project_id AND r.user_id = p_user_id AND r.status = 'PENDING';
  IF FOUND THEN RETURN NEXT v_existing; RETURN; END IF;
  INSERT INTO public.join_requests(
    id, project_id, user_id, message, status, created_at, decided_at, decided_by_user_id
  ) VALUES (p_id, p_project_id, p_user_id, COALESCE(p_message, ''), 'PENDING', p_created_at, NULL, NULL)
  RETURNING * INTO v_existing;
  RETURN NEXT v_existing;
END;
$$;

-- app_service gets a dedicated post-SAVEPOINT identity read.  app_user keeps
-- only its existing caller-scoped lookup; this helper cannot broaden it.
CREATE OR REPLACE FUNCTION lookup_oauth_identity_service(p_provider text, p_provider_user_id text)
RETURNS SETOF public.oauth_identities
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT * FROM public.oauth_identities oi
   WHERE oi.provider = p_provider AND oi.provider_user_id = p_provider_user_id
$$;
REVOKE ALL ON FUNCTION lookup_oauth_identity_service(text, text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION lookup_oauth_identity_service(text, text) TO app_service;

CREATE OR REPLACE FUNCTION lock_user_for_personal_grant(p_user_id text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'personal grant lock requires app_service' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM public.entitlement_grants duplicate
  USING public.entitlement_grants canonical
  WHERE duplicate.subject_type = 'user'
    AND duplicate.subject_id = p_user_id
    AND duplicate.source = 'personal_plan'
    AND duplicate.plan_key = 'personal_free'
    AND duplicate.starts_at = 0
    AND duplicate.expires_at IS NULL
    AND canonical.subject_type = duplicate.subject_type
    AND canonical.subject_id = duplicate.subject_id
    AND canonical.source = duplicate.source
    AND canonical.plan_key = duplicate.plan_key
    AND canonical.key = duplicate.key
    AND canonical.starts_at = duplicate.starts_at
    AND canonical.expires_at IS NOT DISTINCT FROM duplicate.expires_at
    AND canonical.id < duplicate.id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION lock_user_for_personal_grant(text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION lock_user_for_personal_grant(text) TO app_service;

CREATE OR REPLACE FUNCTION append_audit_log(
  p_id text, p_actor_user_id text, p_action text, p_entity_type text, p_entity_id text
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text;
BEGIN
  IF session_user = 'app_user' THEN
    v_actor := public.current_app_user();
    IF v_actor IS NULL OR p_actor_user_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'audit actor mismatch' USING ERRCODE = '42501';
    END IF;
  ELSIF session_user = 'app_service' THEN
    v_actor := p_actor_user_id;
  ELSE
    RAISE EXCEPTION 'audit writer denied' USING ERRCODE = '42501';
  END IF;
  IF (p_action, p_entity_type) NOT IN (
    ('organization.create', 'organization'),
    ('project.create', 'project'),
    ('pledge.accept', 'pledge'),
    ('pr.approve', 'pull_request'),
    ('pr.changes_requested', 'pull_request'),
    ('capacity_pass.apply', 'project')
  ) THEN
    RAISE EXCEPTION 'audit action denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
  VALUES (
    p_id, v_actor, p_action, p_entity_type, p_entity_id,
    (extract(epoch FROM pg_catalog.clock_timestamp()) * 1000)::bigint
  );
END;
$$;
REVOKE ALL ON FUNCTION append_audit_log(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION append_audit_log(text, text, text, text, text) TO app_user, app_service;
REVOKE INSERT, UPDATE, DELETE ON audit_log FROM app_user;
DROP POLICY IF EXISTS audit_log_insert ON audit_log;

-- pg_temp is intentionally named last.  If it is omitted PostgreSQL searches
-- the temporary schema before trusted ordinary schemas, even when public is
-- explicitly configured.  Apply this to the complete DEFINER inventory so an
-- older helper cannot remain the shadowable weak link.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp',
      r.sig
    );
  END LOOP;
END
$$;

-- Final pass-4 pin: no link admission unless the project is currently ACTIVE.
CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text, p_user_id text, p_now bigint, p_created_at bigint
) RETURNS TABLE(
  out_project_id text, out_project_slug text, out_user_id text,
  out_role text, out_sponsored boolean, out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_link.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE' THEN RETURN; END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_project.id,p_user_id,'MEMBER',false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id=v_project.id AND pm.user_id=p_user_id;
  out_project_id:=v_member.project_id; out_project_slug:=v_project.slug;
  out_user_id:=v_member.user_id; out_role:=v_member.role;
  out_sponsored:=v_member.sponsored; out_created_at:=v_member.created_at;
  RETURN NEXT;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;

-- Round-17 pass 4: final privacy, admission, and trusted-transition closure.
-- Default privileges belong to the role running migrations, which is not
-- necessarily named postgres.
ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE ON TABLES FROM app_user, app_service;

-- Public profile columns remain readable to authenticated callers; mailbox and
-- platform-security fields are self/service data only.
REVOKE SELECT ON TABLE public.users FROM app_user;
GRANT SELECT (id, username, display_name, bio, locale, created_at) ON TABLE public.users TO app_user;

DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select ON public.projects FOR SELECT USING (
  (visibility = 'PUBLIC' AND status <> 'DRAFT')
  OR public.is_project_member(id)
  OR (
    visibility = 'PRIVATE' AND organization_id IS NOT NULL
    AND public.is_org_member(organization_id)
  )
  OR public.is_platform_admin()
  OR public.has_matching_project_invite(id, 'MEMBER')
);

CREATE OR REPLACE FUNCTION public.lookup_user_for_actor(p_user_id text, p_lock boolean)
RETURNS TABLE (
  id text, email text, username text, display_name text, bio text, locale text,
  is_platform_admin boolean, is_jam_host boolean, created_at bigint,
  username_claimed_at bigint, email_verified_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF session_user <> 'app_service' AND p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RETURN;
  END IF;
  IF p_lock THEN
    PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  END IF;
  RETURN QUERY
    SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
           u.is_platform_admin, u.is_jam_host, u.created_at,
           u.username_claimed_at, u.email_verified_at
      FROM public.users u WHERE u.id = p_user_id;
END
$$;
REVOKE ALL ON FUNCTION public.lookup_user_for_actor(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_user_for_actor(text,boolean) TO app_user, app_service;

REVOKE EXECUTE ON FUNCTION public.lookup_user_by_email(text) FROM app_user;
GRANT EXECUTE ON FUNCTION public.lookup_user_by_email(text) TO app_service;
REVOKE EXECUTE ON FUNCTION public.lookup_auth_user_by_id(text) FROM app_user;
REVOKE EXECUTE ON FUNCTION public.lookup_auth_user_by_email_ci(text) FROM app_user;
REVOKE EXECUTE ON FUNCTION public.lookup_oauth_identity(text,text) FROM app_user;
REVOKE EXECUTE ON FUNCTION public.lookup_live_session_by_id(text,bigint) FROM app_user;
GRANT EXECUTE ON FUNCTION public.lookup_auth_user_by_id(text) TO app_service;
GRANT EXECUTE ON FUNCTION public.lookup_auth_user_by_email_ci(text) TO app_service;
GRANT EXECUTE ON FUNCTION public.lookup_oauth_identity(text,text) TO app_service;
GRANT EXECUTE ON FUNCTION public.lookup_live_session_by_id(text,bigint) TO app_service;
REVOKE EXECUTE ON FUNCTION public.count_owned_active_projects(text) FROM app_user;

CREATE OR REPLACE FUNCTION public.lookup_run_by_id(p_id text)
RETURNS SETOF public.runs
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT r.* FROM public.runs r
   WHERE r.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(r.project_id))
$$;
CREATE OR REPLACE FUNCTION public.lookup_pledge_by_id(p_id text)
RETURNS SETOF public.pledges
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p.* FROM public.pledges p
   WHERE p.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(p.project_id))
$$;
CREATE OR REPLACE FUNCTION public.lookup_pull_by_id(p_id text)
RETURNS SETOF public.pulls
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p.* FROM public.pulls p
   WHERE p.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(p.project_id))
$$;
CREATE OR REPLACE FUNCTION public.lookup_runner_by_id(p_id text)
RETURNS SETOF public.runners
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT r.* FROM public.runners r
   WHERE r.id = p_id
     AND (session_user = 'app_service'
          OR (r.project_id IS NOT NULL AND public.can_read_project_content(r.project_id)))
$$;

CREATE OR REPLACE FUNCTION public.insert_magic_link_token(
  p_id text, p_email text, p_user_id text, p_purpose text, p_session_id text,
  p_redirect_to text, p_token_hash text, p_created_at bigint, p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'magic link minting requires app_service' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.magic_link_tokens(
    id,email,user_id,purpose,session_id,redirect_to,token_hash,created_at,expires_at,consumed_at
  ) VALUES (
    p_id,pg_catalog.lower(p_email),p_user_id,p_purpose,p_session_id,p_redirect_to,
    p_token_hash,v_now,v_now + 900000,NULL
  );
END
$$;

CREATE OR REPLACE FUNCTION public.insert_oauth_state(
  p_id text, p_state_hash text, p_provider text, p_purpose text, p_session_id text,
  p_redirect_to text, p_code_verifier text, p_created_at bigint, p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth state minting requires app_service' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.oauth_states(
    id,state_hash,provider,purpose,session_id,redirect_to,code_verifier,created_at,expires_at,consumed_at
  ) VALUES (
    p_id,p_state_hash,p_provider,p_purpose,p_session_id,p_redirect_to,p_code_verifier,
    v_now,v_now + 600000,NULL
  );
END
$$;

CREATE OR REPLACE FUNCTION public.consume_magic_link_token(p_token_hash text, p_now bigint)
RETURNS TABLE (
  id text, email text, user_id text, purpose text, session_id text, redirect_to text,
  token_hash text, created_at bigint, expires_at bigint, consumed_at bigint
)
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.magic_link_tokens m
     SET consumed_at = (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
   WHERE m.token_hash = p_token_hash AND m.consumed_at IS NULL
     AND m.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
  RETURNING m.id,m.email,m.user_id,m.purpose,m.session_id,m.redirect_to,
            m.token_hash,m.created_at,m.expires_at,m.consumed_at
$$;
REVOKE ALL ON FUNCTION public.consume_magic_link_token(text,bigint) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.consume_magic_link_token(text,bigint) TO app_service;

CREATE OR REPLACE FUNCTION public.mark_email_verified(p_user_id text, p_at bigint)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'email verification requires app_service' USING ERRCODE = '42501';
  END IF;
  UPDATE public.users u SET email_verified_at = COALESCE(u.email_verified_at, v_now)
   WHERE u.id = p_user_id;
END
$$;
REVOKE ALL ON FUNCTION public.mark_email_verified(text,bigint) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.mark_email_verified(text,bigint) TO app_service;

CREATE OR REPLACE FUNCTION public.adopt_user_email(p_user_id text,p_email text,p_at bigint)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_current text;
  v_adopted text;
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'adopting an address requires app_service' USING ERRCODE='42501';
  END IF;
  IF pg_catalog.lower(p_email) LIKE '%@placeholder.invalid' THEN RETURN false; END IF;
  PERFORM public.lock_email_key(p_email);
  SELECT u.email INTO v_current FROM public.users u WHERE u.id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_current NOT LIKE '%@placeholder.invalid'
     OR pg_catalog.lower(v_current)=pg_catalog.lower(p_email)
     OR EXISTS (
       SELECT 1 FROM public.users u
        WHERE pg_catalog.lower(u.email)=pg_catalog.lower(p_email) AND u.id<>p_user_id
     ) THEN RETURN false; END IF;
  UPDATE public.users u SET email=pg_catalog.lower(p_email) WHERE u.id=p_user_id
   RETURNING u.email INTO v_adopted;
  IF v_adopted IS NULL THEN RETURN false; END IF;
  UPDATE public.users u SET email_verified_at=v_now WHERE u.id=p_user_id;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END
$$;
REVOKE ALL ON FUNCTION public.adopt_user_email(text,text,bigint) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.adopt_user_email(text,text,bigint) TO app_service;

CREATE OR REPLACE FUNCTION public.claim_unverified_account(
  p_user_id text,p_at bigint,p_dead_password_hash text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_claimed text;
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'claiming an account requires app_service' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.users u
     SET email_verified_at=v_now,password_hash=p_dead_password_hash,username_claimed_at=NULL,
         display_name=u.username,bio=u.username || ' on MULTIPLAYER',transferred_at=v_now,
         transferred_xid=pg_catalog.pg_current_xact_id()::text::bigint
   WHERE u.id=p_user_id AND u.email_verified_at IS NULL RETURNING u.id INTO v_claimed;
  IF v_claimed IS NULL THEN RETURN false; END IF;
  UPDATE public.sessions s SET revoked_at=v_now
   WHERE s.user_id=p_user_id AND s.revoked_at IS NULL;
  UPDATE public.refresh_tokens r SET consumed_at=v_now FROM public.sessions s
   WHERE r.session_id=s.id AND s.user_id=p_user_id AND r.consumed_at IS NULL;
  DELETE FROM public.oauth_identities o WHERE o.user_id=p_user_id;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.claim_unverified_account(text,bigint,text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.claim_unverified_account(text,bigint,text) TO app_service;

-- Admission is serialized on project+user and the notification is part of the
-- inserted=true transition. No separate caller-visible notification primitive remains.
CREATE OR REPLACE FUNCTION public.lookup_project_by_join_link(p_token_hash text, p_now bigint)
RETURNS TABLE (
  link_id text, project_id text, created_by_user_id text, created_at bigint,
  expires_at bigint, revoked_at bigint, project_slug text, visibility text,
  status text, archived_at bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT l.id,l.project_id,l.created_by_user_id,l.created_at,l.expires_at,l.revoked_at,
         p.slug,p.visibility,p.status,p.archived_at
    FROM public.project_join_links l JOIN public.projects p ON p.id = l.project_id
   WHERE l.token_hash = p_token_hash AND l.revoked_at IS NULL
     AND l.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
     AND p.archived_at IS NULL AND p.status = 'ACTIVE' AND p.visibility <> 'PRIVATE'
$$;

CREATE OR REPLACE FUNCTION public.insert_join_request_guarded(
  p_id text, p_user_id text, p_project_id text, p_message text, p_token_hash text
) RETURNS TABLE(
  out_id text, out_project_id text, out_user_id text, out_message text, out_status text,
  out_created_at bigint, out_decided_at bigint, out_decided_by_user_id text,
  out_inserted boolean
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_project public.projects%ROWTYPE;
  v_link public.project_join_links%ROWTYPE;
  v_rows integer := 0;
  v_display text;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join request user mismatch' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_project_id || ':' || p_user_id, 0)
  );
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE' THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_members pm
     WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id
  ) THEN RETURN; END IF;
  IF p_token_hash IS NOT NULL THEN
    SELECT * INTO v_link FROM public.project_join_links l
     WHERE l.token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND OR v_link.project_id IS DISTINCT FROM p_project_id
       OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now THEN RETURN; END IF;
  ELSIF NOT public.can_view_project(p_project_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.join_requests AS jr(
    id,project_id,user_id,message,status,created_at,decided_at,decided_by_user_id
  ) VALUES (p_id,p_project_id,p_user_id,COALESCE(p_message,''),'PENDING',v_now,NULL,NULL)
  ON CONFLICT (project_id,user_id) WHERE status = 'PENDING' DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 1 THEN
    SELECT u.display_name INTO v_display FROM public.users u WHERE u.id = p_user_id;
    INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
    SELECT 'ntf_' || pg_catalog.encode(public.gen_random_bytes(16),'hex'), pm.user_id,
           'Project update', COALESCE(v_display,p_user_id) || ' requested to join', false, v_now
      FROM public.project_members pm
     WHERE pm.project_id = p_project_id AND pm.role IN ('OWNER','ADMIN','MAINTAINER');
  END IF;
  RETURN QUERY
    SELECT jr.id,jr.project_id,jr.user_id,jr.message,jr.status,jr.created_at,
           jr.decided_at,jr.decided_by_user_id,v_rows = 1
      FROM public.join_requests jr
     WHERE jr.project_id = p_project_id AND jr.user_id = p_user_id AND jr.status = 'PENDING';
END
$$;

CREATE OR REPLACE FUNCTION public.decide_join_request_guarded(
  p_request_id text, p_status text, p_actor_id text
) RETURNS SETOF public.join_requests
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_request public.join_requests%ROWTYPE;
  v_project public.projects%ROWTYPE;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user() OR p_status NOT IN ('APPROVED','DENIED') THEN
    RAISE EXCEPTION 'join request decision denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id = p_request_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_request.project_id || ':' || v_request.user_id, 0)
  );
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT public.can_manage_project_members(v_request.project_id,p_actor_id) THEN
    RAISE EXCEPTION 'join request decision denied' USING ERRCODE = '42501';
  END IF;
  IF v_request.status <> 'PENDING' THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_request.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE' THEN RETURN; END IF;
  UPDATE public.join_requests r SET status=p_status,decided_at=v_now,decided_by_user_id=p_actor_id
   WHERE r.id=p_request_id AND r.status='PENDING' RETURNING * INTO v_request;
  IF NOT FOUND THEN RETURN; END IF;
  IF p_status='APPROVED' THEN
    INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
    VALUES(v_request.project_id,v_request.user_id,'MEMBER',false,v_now)
    ON CONFLICT(project_id,user_id) DO NOTHING;
  END IF;
  RETURN NEXT v_request;
END
$$;

DROP POLICY IF EXISTS join_requests_select ON public.join_requests;
CREATE POLICY join_requests_select ON public.join_requests FOR SELECT USING (
  user_id = public.current_app_user()
  OR public.can_manage_project_members(project_id, public.current_app_user())
);
REVOKE EXECUTE ON FUNCTION public.insert_join_request_via_link(text,text,text,text,text,bigint,bigint)
  FROM app_user;
REVOKE EXECUTE ON FUNCTION public.notify_project_maintainers(text,text,text,bigint) FROM app_user;
REVOKE EXECUTE ON FUNCTION public.ensure_project_member_from_approval(text,text,text,bigint)
  FROM app_user;

CREATE OR REPLACE FUNCTION public.lock_project_guarded(p_project_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT public.can_manage_project_members(p_project_id, public.current_app_user()) THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.projects p WHERE p.id = p_project_id FOR NO KEY UPDATE;
  RETURN FOUND;
END
$$;

GRANT EXECUTE ON FUNCTION public.mint_project_invite(text,text,text,text,text,text,bigint,bigint)
  TO app_service;

-- Final ACLs and trusted paths must follow every replacement above.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;

-- The link transitions are repeated at the literal end because the compatibility
-- replacements immediately above preserve older signatures.  These definitions
-- are the effective implementations.
CREATE OR REPLACE FUNCTION public.mint_project_join_link(
  p_id text, p_project_id text, p_actor_id text,
  p_created_at bigint, p_expires_at bigint
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_token text;
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_duration bigint := p_expires_at - p_created_at;
  v_project public.projects%ROWTYPE;
BEGIN
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE'
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE = '42501';
  END IF;
  IF v_duration <= 0 OR v_duration > 2592000000 THEN
    RAISE EXCEPTION 'join-link duration invalid' USING ERRCODE = '22023';
  END IF;
  v_token := 'pjl_' || pg_catalog.encode(public.gen_random_bytes(32), 'hex');
  INSERT INTO public.project_join_links(
    id, project_id, token_hash, created_by_user_id, created_at, expires_at, revoked_at
  ) VALUES (
    p_id, p_project_id, pg_catalog.encode(public.digest(v_token, 'sha256'), 'hex'),
    p_actor_id, v_now, v_now + v_duration, NULL
  );
  RETURN v_token;
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_project_join_link(
  p_id text, p_project_id text, p_actor_id text, p_revoked_at bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link revoke denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.project_join_links l
   WHERE l.id = p_id AND l.project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.project_join_links l SET revoked_at = v_now
   WHERE l.id = p_id AND l.project_id = p_project_id AND l.revoked_at IS NULL;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text, p_user_id text, p_now bigint, p_created_at bigint
) RETURNS TABLE(
  out_project_id text, out_project_slug text, out_user_id text,
  out_role text, out_sponsored boolean, out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_link.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE' THEN RETURN; END IF;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (v_project.id, p_user_id, 'MEMBER', false, v_now)
  ON CONFLICT (project_id, user_id) DO NOTHING;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id = v_project.id AND pm.user_id = p_user_id;
  out_project_id := v_member.project_id;
  out_project_slug := v_project.slug;
  out_user_id := v_member.user_id;
  out_role := v_member.role;
  out_sponsored := v_member.sponsored;
  out_created_at := v_member.created_at;
  RETURN NEXT;
END
$$;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.project_join_links FROM app_user;

-- The general runner lookup is project-content scoped. Runner owners use this
-- actor-bound projection instead of regaining arbitrary runner enumeration.
CREATE OR REPLACE FUNCTION public.lookup_runner_for_actor(p_id text)
RETURNS SETOF public.runners
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT r.*
    FROM public.runners r
   WHERE r.id = p_id
     AND (
       session_user = 'app_service'
       OR r.owner_user_id = public.current_app_user()
       OR (r.project_id IS NOT NULL AND public.can_read_project_content(r.project_id))
     )
$$;
REVOKE ALL ON FUNCTION public.lookup_runner_for_actor(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_runner_for_actor(text) TO app_user, app_service;
GRANT EXECUTE ON FUNCTION public.lookup_runner_by_id(text) TO app_user, app_service;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;

-- Final pass-4 effective pin: link admission requires a currently ACTIVE project.
CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text, p_user_id text, p_now bigint, p_created_at bigint
) RETURNS TABLE(
  out_project_id text, out_project_slug text, out_user_id text,
  out_role text, out_sponsored boolean, out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_link.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE' THEN RETURN; END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_project.id,p_user_id,'MEMBER',false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id=v_project.id AND pm.user_id=p_user_id;
  out_project_id:=v_member.project_id; out_project_slug:=v_project.slug;
  out_user_id:=v_member.user_id; out_role:=v_member.role;
  out_sponsored:=v_member.sponsored; out_created_at:=v_member.created_at;
  RETURN NEXT;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;

-- Final Round-17 root-of-trust overrides.  These statements deliberately live
-- after every earlier replacement so their ACL and clock decisions are final.

CREATE POLICY outbox_service_all ON public.outbox
  FOR ALL TO app_service USING (true) WITH CHECK (true);
CREATE POLICY webhook_deliveries_service_all ON public.webhook_deliveries
  FOR ALL TO app_service USING (true) WITH CHECK (true);

REVOKE ALL PRIVILEGES ON TABLE public._migrations FROM app_user, app_service;
REVOKE ALL PRIVILEGES ON TABLE public.outbox, public.webhook_deliveries FROM app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.outbox, public.webhook_deliveries TO app_service;

DROP POLICY IF EXISTS projects_insert ON public.projects;
DROP POLICY IF EXISTS projects_update ON public.projects;
DROP POLICY IF EXISTS projects_delete ON public.projects;
DROP POLICY IF EXISTS organizations_insert ON public.organizations;
DROP POLICY IF EXISTS organizations_update ON public.organizations;
DROP POLICY IF EXISTS organizations_delete ON public.organizations;
DROP POLICY IF EXISTS org_members_insert ON public.org_members;
DROP POLICY IF EXISTS org_members_update ON public.org_members;
DROP POLICY IF EXISTS org_members_delete ON public.org_members;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.projects, public.organizations, public.org_members
  FROM app_user;

REVOKE EXECUTE ON FUNCTION public.append_audit_log(text, text, text, text, text)
  FROM app_user, app_service;
REVOKE EXECUTE ON FUNCTION public.external_unsponsored_builder_count(text) FROM app_user;
REVOKE EXECUTE ON FUNCTION public.user_numeric_entitlement(text, text, bigint) FROM app_user;

CREATE OR REPLACE FUNCTION public.external_unsponsored_builder_count_self()
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT public.external_unsponsored_builder_count(public.current_app_user())
$$;
REVOKE ALL ON FUNCTION public.external_unsponsored_builder_count_self() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.external_unsponsored_builder_count_self() TO app_user;

CREATE OR REPLACE FUNCTION public.user_numeric_entitlement_self(p_key text)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT public.user_numeric_entitlement(
    public.current_app_user(),
    p_key,
    (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
  )
$$;
REVOKE ALL ON FUNCTION public.user_numeric_entitlement_self(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_numeric_entitlement_self(text) TO app_user;

CREATE OR REPLACE FUNCTION public.lookup_project_by_id(p_id text)
RETURNS SETOF public.projects
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p.* FROM public.projects p
   WHERE p.id = p_id
     AND (session_user = 'app_service' OR public.can_view_project(p.id))
$$;

CREATE OR REPLACE FUNCTION public.lookup_project_by_slug(p_slug text)
RETURNS SETOF public.projects
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p.* FROM public.projects p
   WHERE p.slug = p_slug
     AND (session_user = 'app_service' OR public.can_view_project(p.id))
$$;

CREATE OR REPLACE FUNCTION public.lookup_channel_by_id(p_id text)
RETURNS SETOF public.channels
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT c.* FROM public.channels c
   WHERE c.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(c.project_id))
$$;

CREATE OR REPLACE FUNCTION public.lookup_proposal_by_id(p_id text)
RETURNS SETOF public.proposals
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p.* FROM public.proposals p
   WHERE p.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(p.project_id))
$$;

CREATE OR REPLACE FUNCTION public.lookup_task_by_id(p_id text)
RETURNS SETOF public.tasks
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT t.* FROM public.tasks t
   WHERE t.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(t.project_id))
$$;

CREATE OR REPLACE FUNCTION public.lookup_build_slot_by_id(p_id text)
RETURNS SETOF public.build_slots
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT s.* FROM public.build_slots s
   WHERE s.id = p_id
     AND (session_user = 'app_service' OR public.can_read_project_content(s.project_id))
$$;

CREATE OR REPLACE FUNCTION public.can_sponsor_project_builder(p_project_id text, p_actor_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p_actor_id IS NOT NULL
    AND p_actor_id = public.current_app_user()
    AND EXISTS (
      SELECT 1 FROM public.projects p
       WHERE p.id = p_project_id
         AND (
           p.owner_user_id = p_actor_id
           OR (
             (
               EXISTS (
                 SELECT 1 FROM public.project_members pm
                  WHERE pm.project_id = p.id AND pm.user_id = p_actor_id
                    AND pm.role IN ('OWNER', 'ADMIN')
               )
               OR EXISTS (
                 SELECT 1 FROM public.org_members om
                  WHERE om.organization_id = p.organization_id AND om.user_id = p_actor_id
                    AND om.role IN ('ORG_OWNER', 'ORG_ADMIN')
               )
             )
             AND (
               EXISTS (
                 SELECT 1 FROM public.project_members pm
                  WHERE pm.project_id = p.id AND pm.user_id = p_actor_id AND pm.role = 'OWNER'
               )
               OR EXISTS (
                 SELECT 1 FROM public.org_members om
                  WHERE om.organization_id = p.organization_id AND om.user_id = p_actor_id
                    AND om.role IN ('ORG_OWNER', 'ORG_BILLING_ADMIN')
               )
             )
           )
         )
    )
$$;

CREATE OR REPLACE FUNCTION public.lookup_invite_by_token(p_token text)
RETURNS SETOF public.invites
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT i.* FROM public.invites i
   JOIN public.projects p ON p.id = i.project_id
   WHERE i.token = p_token
     AND i.accepted_at IS NULL
     AND i.revoked_at IS NULL
     AND COALESCE(i.expires_at, i.created_at + 604800000) >
       (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
     AND p.archived_at IS NULL
     AND p.status <> 'ARCHIVED'
$$;

CREATE OR REPLACE FUNCTION public.mint_project_invite(
  p_id text, p_project_id text, p_email text, p_role text, p_token text,
  p_actor_id text, p_created_at bigint, p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_project public.projects%ROWTYPE;
BEGIN
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status = 'ARCHIVED'
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id)
     OR p_role NOT IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER','OBSERVER','SPONSOR')
     OR (p_role IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER')
         AND NOT public.can_manage_project_members(p_project_id, p_actor_id))
     OR (p_role = 'SPONSOR' AND NOT EXISTS (
       SELECT 1 FROM public.projects p
        WHERE p.id = p_project_id AND (
          p.owner_user_id = p_actor_id
          OR EXISTS (
            SELECT 1 FROM public.org_members om
             WHERE om.organization_id = p.organization_id AND om.user_id = p_actor_id
               AND om.role IN ('ORG_OWNER','ORG_BILLING_ADMIN')
          )
        )
     )) THEN
    RAISE EXCEPTION 'invite mint denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.invites(
    id, project_id, email, role, token, created_at, created_by_user_id,
    expires_at, accepted_at, accepted_by_user_id, revoked_at
  ) VALUES (
    p_id, p_project_id, pg_catalog.lower(p_email), p_role, p_token, v_now,
    p_actor_id, v_now + 604800000, NULL, NULL, NULL
  );
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_project_invite(
  p_id text, p_actor_id text, p_now bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project_id text;
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  SELECT i.project_id INTO v_project_id FROM public.invites i WHERE i.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(v_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'invite revoke denied' USING ERRCODE = '42501';
  END IF;
  UPDATE public.invites i SET revoked_at = v_now
   WHERE i.id = p_id AND i.revoked_at IS NULL AND i.accepted_at IS NULL;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_project_join_link(
  p_id text, p_project_id text, p_actor_id text, p_revoked_at bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link revoke denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.project_join_links l
   WHERE l.id = p_id AND l.project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.project_join_links l SET revoked_at = v_now
   WHERE l.id = p_id AND l.project_id = p_project_id AND l.revoked_at IS NULL;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.stamp_session_reauth_by_bearer(p_token_hash text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'service reauth required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.sessions s SET reauthenticated_at = v_now
   WHERE s.token = p_token_hash AND s.user_id = public.current_app_user()
     AND s.revoked_at IS NULL AND s.expires_at > v_now;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION public.stamp_session_reauth_by_bearer(text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.stamp_session_reauth_by_bearer(text) TO app_service;

CREATE OR REPLACE FUNCTION public.session_has_recent_reauth(p_token_hash text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.sessions s
     WHERE s.token = p_token_hash
       AND s.user_id = public.current_app_user()
       AND s.revoked_at IS NULL
       AND s.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
       AND s.reauthenticated_at IS NOT NULL
       AND s.reauthenticated_at >
         (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint - 600000
  )
$$;
REVOKE ALL ON FUNCTION public.session_has_recent_reauth(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.session_has_recent_reauth(text) TO app_user;

CREATE OR REPLACE FUNCTION public.stamp_session_reauth_service(p_session_id text, p_user_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'service reauth required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.sessions s SET reauthenticated_at = v_now
   WHERE s.id = p_session_id AND s.user_id = p_user_id
     AND s.revoked_at IS NULL AND s.expires_at > v_now;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION public.stamp_session_reauth_service(text, text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.stamp_session_reauth_service(text, text) TO app_service;

-- Re-apply trusted paths after the final replacements.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;

-- Round-17 pass 3: final root-of-trust and database-time authority pins.
REVOKE ALL ON TABLE public._migrations FROM app_user, app_service;

DROP POLICY IF EXISTS webhook_deliveries_all ON public.webhook_deliveries;
DROP POLICY IF EXISTS outbox_all ON public.outbox;
REVOKE ALL ON TABLE public.webhook_deliveries FROM app_user;
REVOKE ALL ON TABLE public.outbox FROM app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.webhook_deliveries TO app_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.outbox TO app_service;

DROP POLICY IF EXISTS sessions_insert ON public.sessions;
DROP POLICY IF EXISTS sessions_update ON public.sessions;
DROP POLICY IF EXISTS sessions_delete ON public.sessions;
DROP POLICY IF EXISTS refresh_tokens_insert ON public.refresh_tokens;
DROP POLICY IF EXISTS refresh_tokens_update ON public.refresh_tokens;
DROP POLICY IF EXISTS refresh_tokens_delete ON public.refresh_tokens;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.sessions FROM app_user;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.refresh_tokens FROM app_user;
REVOKE EXECUTE ON FUNCTION public.issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) FROM app_user;
REVOKE EXECUTE ON FUNCTION public.consume_magic_link_token(text, bigint) FROM app_user;

CREATE OR REPLACE FUNCTION public.lookup_session_user(p_token text, p_now bigint)
RETURNS TABLE (
  id text, email text, username text, display_name text, bio text, locale text,
  is_platform_admin boolean, is_jam_host boolean, created_at bigint,
  username_claimed_at bigint, email_verified_at bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  WHERE s.token = pg_catalog.encode(
          public.digest(pg_catalog.convert_to(p_token, 'UTF8'), 'sha256'), 'hex'
        )
    AND s.revoked_at IS NULL
    AND s.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

CREATE OR REPLACE FUNCTION public.lookup_live_session(p_token text, p_now bigint)
RETURNS SETOF public.sessions
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT s.*
  FROM public.sessions s
  WHERE s.token = pg_catalog.encode(
          public.digest(pg_catalog.convert_to(p_token, 'UTF8'), 'sha256'), 'hex'
        )
    AND s.revoked_at IS NULL
    AND s.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

CREATE OR REPLACE FUNCTION public.lookup_live_session_by_id(p_session_id text, p_now bigint)
RETURNS TABLE (id text, user_id text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT s.id, s.user_id
  FROM public.sessions s
  WHERE s.id = p_session_id
    AND s.revoked_at IS NULL
    AND s.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

CREATE OR REPLACE FUNCTION public.touch_session(p_token_hash text, p_at bigint)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  UPDATE public.sessions s
     SET last_used_at = v_now
   WHERE s.token = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > v_now
     AND (s.last_used_at IS NULL OR v_now - s.last_used_at >= 60000);
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_oauth_state(p_state_hash text, p_now bigint)
RETURNS TABLE (
  id text, state_hash text, provider text, purpose text, session_id text,
  redirect_to text, code_verifier text, created_at bigint, expires_at bigint,
  consumed_at bigint
)
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.oauth_states os
     SET consumed_at = (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
   WHERE os.state_hash = p_state_hash
     AND os.consumed_at IS NULL
     AND os.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
  RETURNING os.id, os.state_hash, os.provider, os.purpose, os.session_id,
            os.redirect_to, os.code_verifier, os.created_at, os.expires_at, os.consumed_at
$$;

CREATE OR REPLACE FUNCTION public.issue_session(
  p_id text, p_user_id text, p_token text, p_created_at bigint, p_expires_at bigint,
  p_ip text, p_user_agent text, p_decided_at bigint, p_refresh_id text,
  p_refresh_token_hash text, p_refresh_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_transferred_at bigint;
  v_transferred_xid bigint;
BEGIN
  IF session_user <> 'app_service' OR p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'session issue denied' USING ERRCODE = '42501';
  END IF;
  SELECT u.transferred_at, u.transferred_xid
    INTO v_transferred_at, v_transferred_xid
    FROM public.users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'user does not exist' USING ERRCODE = '23503'; END IF;
  IF p_decided_at IS NULL
     OR (v_transferred_at IS NOT NULL
         AND v_transferred_at >= p_decided_at
         AND (v_transferred_xid IS NULL
              OR v_transferred_xid <> pg_catalog.pg_current_xact_id()::text::bigint)) THEN
    RAISE EXCEPTION 'authorization predates an account transfer' USING ERRCODE = '40001';
  END IF;
  INSERT INTO public.sessions(
    id, user_id, token, created_at, expires_at, revoked_at, last_used_at,
    reauthenticated_at, ip, user_agent
  ) VALUES (
    p_id, p_user_id, p_token, v_now, v_now + 604800000, NULL, NULL, NULL, p_ip, p_user_agent
  );
  INSERT INTO public.refresh_tokens(id, session_id, token_hash, created_at, expires_at, consumed_at)
  VALUES (p_refresh_id, p_id, p_refresh_token_hash, v_now, v_now + 2592000000, NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) TO app_service;

CREATE OR REPLACE FUNCTION public.revoke_session_guarded(
  p_current_token_hash text, p_target_session_id text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_current public.sessions%ROWTYPE;
  v_target_user text;
BEGIN
  SELECT * INTO v_current FROM public.sessions s
   WHERE s.token = p_current_token_hash AND s.revoked_at IS NULL AND s.expires_at > v_now;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.users u WHERE u.id = v_current.user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id = v_current.user_id ORDER BY s.id FOR UPDATE;
  SELECT * INTO v_current FROM public.sessions s
   WHERE s.token = p_current_token_hash AND s.revoked_at IS NULL AND s.expires_at > v_now;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT s.user_id INTO v_target_user FROM public.sessions s
   WHERE s.id = p_target_session_id AND s.revoked_at IS NULL;
  IF NOT FOUND OR v_target_user IS DISTINCT FROM v_current.user_id THEN RETURN false; END IF;
  IF p_target_session_id <> v_current.id
     AND (v_current.reauthenticated_at IS NULL
          OR v_current.reauthenticated_at <= v_now - 600000) THEN
    RAISE EXCEPTION 'recent reauthentication required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.sessions s SET revoked_at = v_now
   WHERE s.id = p_target_session_id AND s.revoked_at IS NULL;
  UPDATE public.refresh_tokens rt SET consumed_at = v_now
   WHERE rt.session_id = p_target_session_id AND rt.consumed_at IS NULL;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_session_guarded(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_session_guarded(text, text) TO app_user;

CREATE OR REPLACE FUNCTION public.revoke_other_sessions_guarded(p_current_token_hash text)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_current public.sessions%ROWTYPE;
  v_ids text[];
  v_count integer := 0;
BEGIN
  SELECT * INTO v_current FROM public.sessions s
   WHERE s.token = p_current_token_hash AND s.revoked_at IS NULL AND s.expires_at > v_now;
  IF NOT FOUND THEN RETURN -1; END IF;
  PERFORM 1 FROM public.users u WHERE u.id = v_current.user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id = v_current.user_id ORDER BY s.id FOR UPDATE;
  SELECT * INTO v_current FROM public.sessions s
   WHERE s.token = p_current_token_hash AND s.revoked_at IS NULL AND s.expires_at > v_now;
  IF NOT FOUND THEN RETURN -1; END IF;
  IF v_current.reauthenticated_at IS NULL OR v_current.reauthenticated_at <= v_now - 600000 THEN
    RAISE EXCEPTION 'recent reauthentication required' USING ERRCODE = '42501';
  END IF;
  WITH revoked AS (
    UPDATE public.sessions s SET revoked_at = v_now
     WHERE s.user_id = v_current.user_id AND s.id <> v_current.id
       AND s.revoked_at IS NULL AND s.expires_at > v_now
     RETURNING s.id
  ) SELECT pg_catalog.array_agg(id), count(*)::integer INTO v_ids, v_count FROM revoked;
  IF v_count > 0 THEN
    UPDATE public.refresh_tokens rt SET consumed_at = v_now
     WHERE rt.session_id = ANY(v_ids) AND rt.consumed_at IS NULL;
  END IF;
  UPDATE public.refresh_tokens rt SET consumed_at = v_now
   WHERE rt.consumed_at IS NULL
     AND EXISTS (
       SELECT 1 FROM public.sessions s
        WHERE s.id = rt.session_id AND s.user_id = v_current.user_id
          AND s.id <> v_current.id AND (s.revoked_at IS NOT NULL OR s.expires_at <= v_now)
     );
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_other_sessions_guarded(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_other_sessions_guarded(text) TO app_user;

CREATE OR REPLACE FUNCTION public.rotate_refresh_token(
  p_presented_hash text, p_next_session_hash text, p_next_refresh_id text,
  p_next_refresh_hash text
) RETURNS TABLE (outcome text, user_id text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_refresh public.refresh_tokens%ROWTYPE;
  v_session public.sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_refresh FROM public.refresh_tokens rt
   WHERE rt.token_hash = p_presented_hash;
  IF NOT FOUND THEN outcome := 'INVALID'; user_id := NULL; RETURN NEXT; RETURN; END IF;
  SELECT * INTO v_session FROM public.sessions s WHERE s.id = v_refresh.session_id;
  IF NOT FOUND THEN outcome := 'INVALID'; user_id := NULL; RETURN NEXT; RETURN; END IF;
  PERFORM 1 FROM public.users u WHERE u.id = v_session.user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id = v_session.user_id ORDER BY s.id FOR UPDATE;
  SELECT * INTO v_refresh FROM public.refresh_tokens rt
   WHERE rt.token_hash = p_presented_hash FOR UPDATE;
  IF NOT FOUND OR v_refresh.session_id IS DISTINCT FROM v_session.id THEN
    outcome := 'INVALID'; user_id := NULL; RETURN NEXT; RETURN;
  END IF;
  SELECT * INTO v_session FROM public.sessions s WHERE s.id = v_refresh.session_id;
  IF NOT FOUND THEN outcome := 'INVALID'; user_id := NULL; RETURN NEXT; RETURN; END IF;
  user_id := v_session.user_id;
  IF v_refresh.consumed_at IS NOT NULL THEN
    IF v_now - v_refresh.consumed_at > 10000 THEN
      UPDATE public.sessions s SET revoked_at = v_now
       WHERE s.id = v_session.id AND s.revoked_at IS NULL;
      UPDATE public.refresh_tokens rt SET consumed_at = v_now
       WHERE rt.session_id = v_session.id AND rt.consumed_at IS NULL;
      outcome := 'REUSED';
    ELSE
      outcome := 'GRACE';
    END IF;
    RETURN NEXT; RETURN;
  END IF;
  IF v_refresh.expires_at <= v_now OR v_session.revoked_at IS NOT NULL
     OR v_session.expires_at <= v_now THEN
    outcome := 'INVALID'; RETURN NEXT; RETURN;
  END IF;
  UPDATE public.refresh_tokens rt SET consumed_at = v_now WHERE rt.id = v_refresh.id;
  UPDATE public.sessions s SET token = p_next_session_hash, expires_at = v_now + 604800000
   WHERE s.id = v_session.id;
  INSERT INTO public.refresh_tokens(id, session_id, token_hash, created_at, expires_at, consumed_at)
  VALUES (p_next_refresh_id, v_session.id, p_next_refresh_hash, v_now, v_now + 2592000000, NULL);
  outcome := 'ROTATED'; RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.rotate_refresh_token(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rotate_refresh_token(text, text, text, text) TO app_user;
REVOKE ALL ON FUNCTION mint_project_join_link(text, text, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mint_project_join_link(text, text, text, text, bigint, bigint) TO app_user;

CREATE OR REPLACE FUNCTION revoke_project_join_link(
  p_id text,
  p_project_id text,
  p_actor_id text,
  p_revoked_at bigint
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_revoked_at IS NULL THEN
    RAISE EXCEPTION 'join-link revoke timestamp required' USING ERRCODE = '22004';
  END IF;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link revoke denied' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
    FROM public.project_join_links
   WHERE id = p_id
     AND project_id = p_project_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.project_join_links
     SET revoked_at = p_revoked_at
   WHERE id = p_id
     AND project_id = p_project_id
     AND revoked_at IS NULL;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION revoke_project_join_link(text, text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION revoke_project_join_link(text, text, text, bigint) TO app_user;

REVOKE INSERT, UPDATE ON project_join_links FROM app_user;
GRANT UPDATE (revoked_at) ON project_join_links TO app_user;

DROP POLICY IF EXISTS project_join_links_insert ON project_join_links;
DROP POLICY IF EXISTS project_join_links_update ON project_join_links;
CREATE POLICY project_join_links_update ON project_join_links FOR UPDATE
USING (can_manage_project_invites(project_id, current_app_user()))
WITH CHECK (can_manage_project_invites(project_id, current_app_user()));

-- 4. Session issuance is a service operation. Every production caller already uses the
-- service pool; leaving EXECUTE on app_user made the current-actor GUC the only barrier.

REVOKE EXECUTE ON FUNCTION issue_session(
  text, text, text, bigint, bigint, text, text, bigint, text, text, bigint
) FROM app_user;

-- 5. Mailbox proof belongs to the address, not to the row. Clear it whenever any role
-- changes the address; trusted functions that adopt an address stamp proof in a second
-- statement inside the same transaction.

CREATE OR REPLACE FUNCTION users_guard_trusted_columns() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.email IS DISTINCT FROM OLD.email THEN
    NEW.email_verified_at := NULL;
  END IF;

  IF session_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.email_verified_at := NULL;
      NEW.transferred_at := NULL;
      NEW.transferred_xid := NULL;
      NEW.is_platform_admin := false;
      NEW.is_jam_host := false;
    ELSE
      IF NEW.email IS NOT DISTINCT FROM OLD.email THEN
        NEW.email_verified_at := OLD.email_verified_at;
      END IF;
      NEW.transferred_at := OLD.transferred_at;
      NEW.transferred_xid := OLD.transferred_xid;
      NEW.is_platform_admin := OLD.is_platform_admin;
      NEW.is_jam_host := OLD.is_jam_host;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 6. Joining and revoking serialize on the link row. The live-state decision is made
-- only after the FOR UPDATE lock is held, so a revoke that committed first always wins.

CREATE OR REPLACE FUNCTION join_project_by_link(
  p_token_hash text,
  p_user_id text,
  p_now bigint,
  p_created_at bigint
)
RETURNS TABLE (
  out_project_id text,
  out_project_slug text,
  out_user_id text,
  out_role text,
  out_sponsored boolean,
  out_created_at bigint
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link project_join_links%ROWTYPE;
  v_project projects%ROWTYPE;
  v_member project_members%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_link
    FROM project_join_links
   WHERE token_hash = p_token_hash
   FOR UPDATE;
  IF NOT FOUND
     OR v_link.revoked_at IS NOT NULL
     OR v_link.expires_at <= p_now THEN
    RETURN;
  END IF;

  SELECT * INTO v_project FROM projects WHERE id = v_link.project_id;
  IF NOT FOUND
     OR v_project.archived_at IS NOT NULL
     OR v_project.status = 'ARCHIVED'
     OR v_project.visibility = 'PRIVATE' THEN
    RETURN;
  END IF;

  INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
  VALUES (v_project.id, p_user_id, 'MEMBER', false, p_created_at)
  ON CONFLICT (project_id, user_id) DO NOTHING;

  SELECT * INTO v_member
    FROM project_members
   WHERE project_members.project_id = v_project.id
     AND project_members.user_id = p_user_id;

  out_project_id := v_member.project_id;
  out_project_slug := v_project.slug;
  out_user_id := v_member.user_id;
  out_role := v_member.role;
  out_sponsored := v_member.sponsored;
  out_created_at := v_member.created_at;
  RETURN NEXT;
END;
$$;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.join_requests FROM app_user;
DROP POLICY IF EXISTS join_requests_insert ON public.join_requests;
DROP POLICY IF EXISTS join_requests_update ON public.join_requests;

CREATE OR REPLACE FUNCTION public.insert_join_request_guarded(
  p_id text, p_user_id text, p_project_id text, p_message text, p_token_hash text
) RETURNS TABLE(
  out_id text, out_project_id text, out_user_id text, out_message text, out_status text,
  out_created_at bigint, out_decided_at bigint, out_decided_by_user_id text,
  out_inserted boolean
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_project public.projects%ROWTYPE;
  v_rows integer := 0;
  v_link public.project_join_links%ROWTYPE;
  v_display text;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join request user mismatch' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_project_id || ':' || p_user_id, 0)
  );
  IF p_token_hash IS NOT NULL THEN
    SELECT * INTO v_link FROM public.project_join_links l
     WHERE l.token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND OR v_link.project_id IS DISTINCT FROM p_project_id
       OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now THEN
      RETURN;
    END IF;
  END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE'
     OR (p_token_hash IS NULL AND NOT public.can_view_project(p_project_id)) THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_members pm
     WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id
  ) THEN RETURN; END IF;
  INSERT INTO public.join_requests AS jr(
    id, project_id, user_id, message, status, created_at, decided_at, decided_by_user_id
  ) VALUES (
    p_id, p_project_id, p_user_id, COALESCE(p_message, ''), 'PENDING', v_now, NULL, NULL
  ) ON CONFLICT (project_id, user_id) WHERE status = 'PENDING' DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 1 THEN
    SELECT u.display_name INTO v_display FROM public.users u WHERE u.id = p_user_id;
    INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
    SELECT 'ntf_' || pg_catalog.encode(public.gen_random_bytes(16),'hex'), pm.user_id,
           'Project update', COALESCE(v_display,p_user_id) || ' requested to join', false, v_now
      FROM public.project_members pm
     WHERE pm.project_id = p_project_id AND pm.role IN ('OWNER','ADMIN','MAINTAINER');
  END IF;
  RETURN QUERY
    SELECT jr.id, jr.project_id, jr.user_id, jr.message, jr.status,
           jr.created_at, jr.decided_at, jr.decided_by_user_id, v_rows = 1
      FROM public.join_requests jr
     WHERE jr.project_id = p_project_id AND jr.user_id = p_user_id AND jr.status = 'PENDING';
END
$$;
REVOKE ALL ON FUNCTION public.insert_join_request_guarded(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.insert_join_request_guarded(text,text,text,text,text) TO app_user;

CREATE OR REPLACE FUNCTION public.decide_join_request_guarded(
  p_request_id text, p_status text, p_actor_id text
) RETURNS SETOF public.join_requests
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_request public.join_requests%ROWTYPE;
  v_project public.projects%ROWTYPE;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR p_status NOT IN ('APPROVED','DENIED') THEN
    RAISE EXCEPTION 'join request decision denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id = p_request_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_request.project_id || ':' || v_request.user_id, 0)
  );
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT public.can_manage_project_members(v_request.project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join request decision denied' USING ERRCODE = '42501';
  END IF;
  IF v_request.status <> 'PENDING' THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_request.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE' THEN
    RETURN;
  END IF;
  UPDATE public.join_requests r
     SET status = p_status, decided_at = v_now, decided_by_user_id = p_actor_id
   WHERE r.id = p_request_id AND r.status = 'PENDING'
   RETURNING * INTO v_request;
  IF NOT FOUND THEN RETURN; END IF;
  IF p_status = 'APPROVED' THEN
    INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
    VALUES (v_request.project_id, v_request.user_id, 'MEMBER', false, v_now)
    ON CONFLICT (project_id, user_id) DO NOTHING;
  END IF;
  RETURN NEXT v_request;
END
$$;
REVOKE ALL ON FUNCTION public.decide_join_request_guarded(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decide_join_request_guarded(text,text,text) TO app_user;

CREATE OR REPLACE FUNCTION public.oauth_link_identity(
  p_user_id text, p_provider text, p_provider_user_id text, p_login text,
  p_id text, p_created_at bigint, p_state_hash text, p_now bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' OR p_provider <> 'github' THEN
    RAISE EXCEPTION 'oauth identity link requires app_service'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.oauth_states os
     WHERE os.state_hash = p_state_hash AND os.provider = p_provider
       AND os.consumed_at IS NOT NULL
       AND os.consumed_at > v_now - 60000
  ) THEN
    RAISE EXCEPTION 'oauth identity link requires a recently consumed state'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.oauth_identities(
    id, user_id, provider, provider_user_id, login, created_at
  ) VALUES (p_id, p_user_id, p_provider, p_provider_user_id, p_login, v_now);
END
$$;
REVOKE ALL ON FUNCTION public.oauth_link_identity(text,text,text,text,text,bigint,text,bigint)
  FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.oauth_link_identity(text,text,text,text,text,bigint,text,bigint)
  TO app_service;

CREATE OR REPLACE FUNCTION public.audit_pledge_accept_transition()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF OLD.status = 'OFFERED' AND NEW.status = 'ACCEPTED' THEN
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'pledge acceptance actor required' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
    VALUES (
      'aud_' || pg_catalog.encode(public.gen_random_bytes(16), 'hex'),
      v_actor, 'pledge.accept', 'pledge', NEW.id, v_now
    );
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS audit_pledge_accept_transition_trg ON public.pledges;
CREATE TRIGGER audit_pledge_accept_transition_trg
AFTER UPDATE OF status ON public.pledges
FOR EACH ROW EXECUTE FUNCTION public.audit_pledge_accept_transition();
REVOKE ALL ON FUNCTION public.audit_pledge_accept_transition() FROM PUBLIC, app_user, app_service;

CREATE OR REPLACE FUNCTION public.audit_pull_review_transition()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_action text;
BEGIN
  IF NEW.state IS DISTINCT FROM OLD.state
     AND NEW.state IN ('approved','changes_requested') THEN
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'pull review actor required' USING ERRCODE = '42501';
    END IF;
    v_action := CASE NEW.state WHEN 'approved' THEN 'pr.approve' ELSE 'pr.changes_requested' END;
    INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
    VALUES (
      'aud_' || pg_catalog.encode(public.gen_random_bytes(16), 'hex'),
      v_actor, v_action, 'pull_request', NEW.id, v_now
    );
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS audit_pull_review_transition_trg ON public.pulls;
CREATE TRIGGER audit_pull_review_transition_trg
AFTER UPDATE OF state ON public.pulls
FOR EACH ROW EXECUTE FUNCTION public.audit_pull_review_transition();
REVOKE ALL ON FUNCTION public.audit_pull_review_transition() FROM PUBLIC, app_user, app_service;

CREATE OR REPLACE FUNCTION public.apply_capacity_pass_guarded(
  p_grant_id text, p_audit_id text, p_project_id text, p_actor_id text
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF session_user <> 'app_service' OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT EXISTS (
       SELECT 1 FROM public.projects p
        WHERE p.id = p_project_id AND (
          p.owner_user_id = p_actor_id
          OR EXISTS (
            SELECT 1 FROM public.project_members pm
             WHERE pm.project_id = p.id AND pm.user_id = p_actor_id AND pm.role = 'OWNER'
          )
          OR EXISTS (
            SELECT 1 FROM public.org_members om
             WHERE om.organization_id = p.organization_id AND om.user_id = p_actor_id
               AND om.role IN ('ORG_OWNER','ORG_BILLING_ADMIN')
          )
        )
     ) THEN
    RAISE EXCEPTION 'capacity pass denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.entitlement_grants(
    id, source, plan_key, key, value, subject_type, subject_id,
    starts_at, expires_at, priority
  ) VALUES (
    p_grant_id, 'capacity_pass', 'capacity_pass', 'active_build_slots', '10'::jsonb,
    'project', p_project_id, 0, v_now + 2592000000, 30
  );
  INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
  VALUES (p_audit_id, p_actor_id, 'capacity_pass.apply', 'project', p_project_id, v_now);
END
$$;
REVOKE ALL ON FUNCTION public.apply_capacity_pass_guarded(text,text,text,text)
  FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.apply_capacity_pass_guarded(text,text,text,text) TO app_service;

CREATE OR REPLACE FUNCTION public.lock_project_guarded(p_project_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT public.can_manage_project_members(p_project_id, public.current_app_user()) THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.projects p WHERE p.id = p_project_id FOR NO KEY UPDATE;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION public.lock_project_guarded(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_project_guarded(text) TO app_user;

-- Creation crosses one guarded mutation boundary: ownership, quota, initial
-- rows, and the audit fact either all commit or all roll back.
CREATE OR REPLACE FUNCTION public.create_organization_guarded(
  p_id text, p_slug text, p_name text, p_billing_account_id text,
  p_credit_account_id text, p_audit_id text, p_actor_id text
) RETURNS SETOF public.organizations
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_org public.organizations%ROWTYPE;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor_id) THEN
    RAISE EXCEPTION 'organization creation denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.organizations(id, slug, name, billing_account_id, created_at)
  VALUES (p_id, p_slug, p_name, p_billing_account_id, v_now)
  RETURNING * INTO v_org;
  INSERT INTO public.org_members(organization_id, user_id, role)
  VALUES (p_id, p_actor_id, 'ORG_OWNER');
  INSERT INTO public.credit_accounts(id, owner_type, owner_id, balance_micro)
  VALUES (p_credit_account_id, 'organization', p_id, 0);
  INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
  VALUES (p_audit_id, p_actor_id, 'organization.create', 'organization', p_id, v_now);
  RETURN NEXT v_org;
END
$$;
REVOKE ALL ON FUNCTION public.create_organization_guarded(text,text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_organization_guarded(text,text,text,text,text,text,text) TO app_user;

CREATE OR REPLACE FUNCTION public.create_project_guarded(
  p_id text, p_organization_id text, p_slug text, p_name text, p_tagline text,
  p_description_markdown text, p_visibility text, p_kind text, p_license_spdx text,
  p_category text, p_actor_id text, p_credit_account_id text, p_channel_ids text[],
  p_audit_id text
) RETURNS SETOF public.projects
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_max numeric;
  v_used integer;
  v_project public.projects%ROWTYPE;
  v_names text[] := ARRAY['general','current-build','proposals','releases'];
  i integer;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR p_visibility NOT IN ('PUBLIC','UNLISTED','PRIVATE')
     OR p_kind NOT IN ('OPEN_SOURCE','COMMUNITY_JAM','PRIVATE_COMMERCIAL')
     OR pg_catalog.array_length(p_channel_ids, 1) IS DISTINCT FROM 4 THEN
    RAISE EXCEPTION 'project creation denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = p_actor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project creation denied' USING ERRCODE = '42501';
  END IF;
  IF p_organization_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.org_members om
     WHERE om.organization_id = p_organization_id AND om.user_id = p_actor_id
  ) THEN
    RAISE EXCEPTION 'project organization denied' USING ERRCODE = '42501';
  END IF;
  v_max := COALESCE(public.user_numeric_entitlement(
    p_actor_id, 'max_owned_active_projects', v_now
  ), 3);
  SELECT pg_catalog.count(*)::integer INTO v_used FROM public.projects p
   WHERE p.owner_user_id = p_actor_id AND p.status = 'ACTIVE' AND p.archived_at IS NULL;
  IF v_used >= v_max THEN
    RAISE EXCEPTION 'owned active project quota exceeded'
      USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
  END IF;
  INSERT INTO public.projects(
    id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
    visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at
  ) VALUES (
    p_id, p_organization_id, p_actor_id, p_slug, p_name, p_tagline,
    p_description_markdown, p_visibility, p_kind, 'ACTIVE', p_license_spdx,
    NULL, p_category, v_now, NULL
  ) RETURNING * INTO v_project;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_id, p_actor_id, 'OWNER', false, v_now);
  INSERT INTO public.credit_accounts(id, owner_type, owner_id, balance_micro)
  VALUES (p_credit_account_id, 'project', p_id, 0);
  FOR i IN 1..4 LOOP
    INSERT INTO public.channels(id, project_id, name, topic, kind)
    VALUES (
      p_channel_ids[i], p_id, v_names[i], v_names[i],
      CASE WHEN v_names[i] = 'releases' THEN 'announcement' ELSE 'text' END
    );
  END LOOP;
  INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
  VALUES (p_audit_id, p_actor_id, 'project.create', 'project', p_id, v_now);
  RETURN NEXT v_project;
END
$$;
REVOKE ALL ON FUNCTION public.create_project_guarded(
  text,text,text,text,text,text,text,text,text,text,text,text,text[],text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_project_guarded(
  text,text,text,text,text,text,text,text,text,text,text,text,text[],text
) TO app_user;
REVOKE EXECUTE ON FUNCTION public.create_project_guarded(
  text,text,text,text,text,text,text,text,text,text,text,text,text[],text
) FROM app_user;
GRANT EXECUTE ON FUNCTION public.create_project_guarded(
  text,text,text,text,text,text,text,text,text,text,text,text,text[],text
) TO app_service;

-- These final-order pins must follow every replacement in this migration.
DROP FUNCTION IF EXISTS mint_project_join_link(text, text, text, text, bigint, bigint);
REVOKE INSERT, UPDATE, DELETE ON project_join_links FROM app_user;
DROP POLICY IF EXISTS project_join_links_insert ON project_join_links;
DROP POLICY IF EXISTS project_join_links_update ON project_join_links;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;

DO $$
DECLARE
  v_schema text;
BEGIN
  SELECT n.nspname INTO v_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';
  IF v_schema IS DISTINCT FROM 'public' THEN
    RAISE EXCEPTION 'pgcrypto must be installed in trusted public schema, found %', v_schema;
  END IF;
END
$$;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp',
      r.sig
    );
  END LOOP;
END
$$;

-- Effective final link implementations: duration is caller input; every
-- authoritative instant is derived after the row lock is acquired.
CREATE OR REPLACE FUNCTION public.mint_project_join_link(
  p_id text, p_project_id text, p_actor_id text,
  p_created_at bigint, p_expires_at bigint
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_token text;
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_duration bigint := p_expires_at - p_created_at;
  v_project public.projects%ROWTYPE;
BEGIN
  SELECT * INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE'
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE = '42501';
  END IF;
  IF v_duration <= 0 OR v_duration > 2592000000 THEN
    RAISE EXCEPTION 'join-link duration invalid' USING ERRCODE = '22023';
  END IF;
  v_token := 'pjl_' || pg_catalog.encode(public.gen_random_bytes(32), 'hex');
  INSERT INTO public.project_join_links(
    id, project_id, token_hash, created_by_user_id, created_at, expires_at, revoked_at
  ) VALUES (
    p_id, p_project_id, pg_catalog.encode(public.digest(v_token, 'sha256'), 'hex'),
    p_actor_id, v_now, v_now + v_duration, NULL
  );
  RETURN v_token;
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_project_join_link(
  p_id text, p_project_id text, p_actor_id text, p_revoked_at bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id, p_actor_id) THEN
    RAISE EXCEPTION 'join-link revoke denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.project_join_links l
   WHERE l.id = p_id AND l.project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.project_join_links l SET revoked_at = v_now
   WHERE l.id = p_id AND l.project_id = p_project_id AND l.revoked_at IS NULL;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text, p_user_id text, p_now bigint, p_created_at bigint
) RETURNS TABLE(
  out_project_id text, out_project_slug text, out_user_id text,
  out_role text, out_sponsored boolean, out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_link.project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE' THEN RETURN; END IF;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (v_project.id, p_user_id, 'MEMBER', false, v_now)
  ON CONFLICT (project_id, user_id) DO NOTHING;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id = v_project.id AND pm.user_id = p_user_id;
  out_project_id := v_member.project_id;
  out_project_slug := v_project.slug;
  out_user_id := v_member.user_id;
  out_role := v_member.role;
  out_sponsored := v_member.sponsored;
  out_created_at := v_member.created_at;
  RETURN NEXT;
END
$$;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.project_join_links FROM app_user;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;
