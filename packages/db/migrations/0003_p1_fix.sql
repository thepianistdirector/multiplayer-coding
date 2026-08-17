-- WP-P1: RLS backstops that blocked identity/tenancy under app_user.
-- App-layer DomainError / requireCap remain the primary guard.
--
-- Fixes:
--   1. SECURITY DEFINER lookups for login, session restore, hidden-row error
--      codes (PRIVATE_PROJECT vs NOT_FOUND), invite accept, and quota counts
--      that must not undercount under RLS.
--   2. First org/project member INSERT (chicken-and-egg with is_*_member).
--   3. Self-join project_members (joinCommunity / acceptInvite).
--   4. organizations SELECT when the viewer can see a child project (anon +
--      public catalog) or is a platform admin.
--   5. Invitee visibility on projects (domain canViewProject includes invitees).
--   6. Invitee can SELECT their invite rows; token lookup is DEFINER for
--      FORBIDDEN-on-email-mismatch parity.
--   7. Authenticated SELECT on entitlement_grants so an actor can evaluate
--      another user's builder quota (grantBuilder).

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
        OR (p.organization_id IS NOT NULL AND is_org_member(p.organization_id))
        OR EXISTS (
          SELECT 1 FROM users u
          WHERE u.id = current_app_user() AND u.is_platform_admin
        )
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
  OR (organization_id IS NOT NULL AND is_org_member(organization_id))
  OR EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user() AND u.is_platform_admin
  )
  OR EXISTS (
    SELECT 1
    FROM invites i
    JOIN users u ON u.email = i.email
    WHERE i.project_id = projects.id
      AND u.id = current_app_user()
  )
);

DROP POLICY IF EXISTS org_members_insert ON org_members;
CREATE POLICY org_members_insert ON org_members FOR INSERT WITH CHECK (
  user_id = current_app_user() OR is_org_member(organization_id)
);

DROP POLICY IF EXISTS project_members_insert ON project_members;
CREATE POLICY project_members_insert ON project_members FOR INSERT WITH CHECK (
  user_id = current_app_user() OR is_project_member(project_id)
);

DROP POLICY IF EXISTS organizations_select ON organizations;
CREATE POLICY organizations_select ON organizations FOR SELECT USING (
  is_org_member(id)
  OR EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user() AND u.is_platform_admin
  )
  OR EXISTS (
    SELECT 1 FROM projects p
    WHERE p.organization_id = organizations.id
      AND can_view_project(p.id)
  )
);

DROP POLICY IF EXISTS invites_select ON invites;
CREATE POLICY invites_select ON invites FOR SELECT USING (
  is_project_member(project_id)
  OR EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user() AND u.email = invites.email
  )
);

DROP POLICY IF EXISTS entitlement_grants_select ON entitlement_grants;
CREATE POLICY entitlement_grants_select ON entitlement_grants FOR SELECT USING (
  current_app_user() IS NOT NULL
  OR (subject_type = 'project' AND can_view_project(subject_id))
  OR (subject_type = 'organization' AND is_org_member(subject_id))
  OR (subject_type = 'user' AND subject_id = current_app_user())
);

CREATE OR REPLACE FUNCTION lookup_user_by_email(p_email text)
RETURNS SETOF users
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM users WHERE email = p_email
$$;

CREATE OR REPLACE FUNCTION lookup_session_user(p_token text, p_now bigint)
RETURNS SETOF users
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.*
  FROM sessions s
  JOIN users u ON u.id = s.user_id
  WHERE s.token = p_token
    AND s.expires_at > p_now
$$;

CREATE OR REPLACE FUNCTION lookup_project_by_id(p_id text)
RETURNS SETOF projects
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM projects WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_project_by_slug(p_slug text)
RETURNS SETOF projects
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM projects WHERE slug = p_slug
$$;

CREATE OR REPLACE FUNCTION lookup_organization_by_id(p_id text)
RETURNS SETOF organizations
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM organizations WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_organization_by_slug(p_slug text)
RETURNS SETOF organizations
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM organizations WHERE slug = p_slug
$$;

CREATE OR REPLACE FUNCTION lookup_invite_by_token(p_token text)
RETURNS SETOF invites
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM invites WHERE token = p_token
$$;

CREATE OR REPLACE FUNCTION count_owned_active_projects(p_user_id text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::integer
  FROM projects
  WHERE owner_user_id = p_user_id
    AND status = 'ACTIVE'
    AND archived_at IS NULL
$$;

CREATE OR REPLACE FUNCTION external_unsponsored_builder_count(p_user_id text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::integer
  FROM project_members m
  JOIN projects p ON p.id = m.project_id
  WHERE m.user_id = p_user_id
    AND m.sponsored = false
    AND m.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')
    AND p.owner_user_id <> p_user_id
$$;

CREATE OR REPLACE FUNCTION load_entitlement_grants(p_subject_type text, p_subject_id text)
RETURNS SETOF entitlement_grants
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM entitlement_grants
  WHERE subject_type = p_subject_type
    AND subject_id = p_subject_id
$$;

GRANT EXECUTE ON FUNCTION lookup_user_by_email(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_session_user(text, bigint) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_project_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_project_by_slug(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_organization_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_organization_by_slug(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_invite_by_token(text) TO app_user;
GRANT EXECUTE ON FUNCTION count_owned_active_projects(text) TO app_user;
GRANT EXECUTE ON FUNCTION external_unsponsored_builder_count(text) TO app_user;
GRANT EXECUTE ON FUNCTION load_entitlement_grants(text, text) TO app_user;
