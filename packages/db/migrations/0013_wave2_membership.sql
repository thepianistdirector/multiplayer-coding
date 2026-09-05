-- Wave 2 membership (WP2-C): invite lifecycle columns, join links, join
-- requests, live-invite addressability, and token-gated DEFINER helpers.

-- ---------------------------------------------------------------------------
-- 1. invites: expiry, creator, single-use consumption, revocation
-- ---------------------------------------------------------------------------
ALTER TABLE invites ADD COLUMN created_by_user_id text REFERENCES users (id);
ALTER TABLE invites ADD COLUMN expires_at bigint;
ALTER TABLE invites ADD COLUMN accepted_at bigint;
ALTER TABLE invites ADD COLUMN accepted_by_user_id text REFERENCES users (id);
ALTER TABLE invites ADD COLUMN revoked_at bigint;

-- Legacy rows stay usable for INVITE_TTL_MS from creation (7d), matching
-- in-memory hydrate defaults. OWNER-role leftovers are never "live".
UPDATE invites
   SET expires_at = created_at + 604800000
 WHERE expires_at IS NULL;

-- Invitee may mark consumption under their own GUC (acceptInvite).
DROP POLICY IF EXISTS invites_update_invitee ON invites;
CREATE POLICY invites_update_invitee ON invites FOR UPDATE
USING (
  lower(email) = (SELECT lower(u.email) FROM users u WHERE u.id = current_app_user())
)
WITH CHECK (
  lower(email) = (SELECT lower(u.email) FROM users u WHERE u.id = current_app_user())
);

-- RLS cannot compare OLD vs NEW, so without this an invitee (or any member,
-- via the 0002 invites_update policy) could rewrite role/email/expiry on a
-- live invite and accept an escalated grant. Only lifecycle columns are
-- app-writable: acceptInvite consumes, revokeInvite revokes.
REVOKE UPDATE ON invites FROM app_user;
GRANT UPDATE (accepted_at, accepted_by_user_id, revoked_at) ON invites TO app_user;

DROP POLICY IF EXISTS invites_select ON invites;
CREATE POLICY invites_select ON invites FOR SELECT USING (
  is_project_member(project_id)
  OR EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user()
      AND lower(u.email) = lower(invites.email)
  )
);

-- ---------------------------------------------------------------------------
-- 2. Live-invite helper + addressability (spec §4: unexpired, unconsumed,
--    unrevoked, and never OWNER). Email compare is case-insensitive.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION invite_is_live(
  p_revoked_at bigint,
  p_accepted_at bigint,
  p_expires_at bigint,
  p_created_at bigint,
  p_role text
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT p_revoked_at IS NULL
     AND p_accepted_at IS NULL
     AND p_role <> 'OWNER'
     AND COALESCE(p_expires_at, p_created_at + 604800000)
         > (EXTRACT(EPOCH FROM now()) * 1000)::bigint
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
    JOIN users u ON lower(u.email) = lower(i.email)
    WHERE i.project_id = p_project_id
      AND u.id = current_app_user()
      AND i.role <> 'OWNER'
      AND i.revoked_at IS NULL
      -- Consumed invites grant nothing, even to their acceptor: acceptInvite
      -- inserts membership before consuming, and a removed ex-member must not
      -- keep a self-insert path through a spent invite.
      AND i.accepted_at IS NULL
      AND COALESCE(i.expires_at, i.created_at + 604800000)
          > (EXTRACT(EPOCH FROM now()) * 1000)::bigint
      AND (i.role = p_role OR p_role = 'MEMBER')
  );
$$;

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
          JOIN users u ON lower(u.email) = lower(i.email)
          WHERE i.project_id = p.id
            AND u.id = current_app_user()
            AND invite_is_live(i.revoked_at, i.accepted_at, i.expires_at, i.created_at, i.role)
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
    JOIN users u ON lower(u.email) = lower(i.email)
    WHERE i.project_id = projects.id
      AND u.id = current_app_user()
      AND invite_is_live(i.revoked_at, i.accepted_at, i.expires_at, i.created_at, i.role)
  )
);

-- ---------------------------------------------------------------------------
-- 3. project_join_links
-- ---------------------------------------------------------------------------
CREATE TABLE project_join_links (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  created_by_user_id text NOT NULL REFERENCES users (id),
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  revoked_at bigint
);
CREATE UNIQUE INDEX project_join_links_token_hash_idx ON project_join_links (token_hash);

ALTER TABLE project_join_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_join_links FORCE ROW LEVEL SECURITY;

CREATE POLICY project_join_links_select ON project_join_links FOR SELECT USING (
  can_view_project(project_id) AND is_project_member(project_id)
);
CREATE POLICY project_join_links_insert ON project_join_links FOR INSERT WITH CHECK (
  is_project_member(project_id)
);
CREATE POLICY project_join_links_update ON project_join_links FOR UPDATE
USING (is_project_member(project_id))
WITH CHECK (is_project_member(project_id));

-- ---------------------------------------------------------------------------
-- 4. join_requests (PENDING-only uniqueness so deny-then-re-request works)
-- ---------------------------------------------------------------------------
CREATE TABLE join_requests (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '',
  status text NOT NULL,
  created_at bigint NOT NULL,
  decided_at bigint,
  decided_by_user_id text REFERENCES users (id)
);
CREATE UNIQUE INDEX join_requests_pending_idx
  ON join_requests (project_id, user_id)
  WHERE status = 'PENDING';

ALTER TABLE join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE join_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY join_requests_select ON join_requests FOR SELECT USING (
  user_id = current_app_user() OR is_project_admin(project_id)
);
CREATE POLICY join_requests_insert ON join_requests FOR INSERT WITH CHECK (
  user_id = current_app_user() AND can_view_project(project_id)
);
CREATE POLICY join_requests_update ON join_requests FOR UPDATE
USING (is_project_admin(project_id))
WITH CHECK (is_project_admin(project_id));

-- ---------------------------------------------------------------------------
-- 5. Token-gated DEFINER helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION lookup_project_by_join_link(p_token_hash text, p_now bigint)
RETURNS TABLE (
  link_id text,
  project_id text,
  created_by_user_id text,
  created_at bigint,
  expires_at bigint,
  revoked_at bigint,
  project_slug text,
  visibility text,
  status text,
  archived_at bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    l.id,
    l.project_id,
    l.created_by_user_id,
    l.created_at,
    l.expires_at,
    l.revoked_at,
    p.slug,
    p.visibility,
    p.status,
    p.archived_at
  FROM project_join_links l
  JOIN projects p ON p.id = l.project_id
  WHERE l.token_hash = p_token_hash
    AND l.revoked_at IS NULL
    AND l.expires_at > p_now
$$;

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
     AND revoked_at IS NULL
     AND expires_at > p_now;
  IF NOT FOUND THEN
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

CREATE OR REPLACE FUNCTION insert_join_request_via_link(
  p_token_hash text,
  p_id text,
  p_user_id text,
  p_project_id text,
  p_message text,
  p_created_at bigint,
  p_now bigint
)
RETURNS SETOF join_requests
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link project_join_links%ROWTYPE;
  v_project projects%ROWTYPE;
  v_existing join_requests%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_link
    FROM project_join_links
   WHERE token_hash = p_token_hash
     AND revoked_at IS NULL
     AND expires_at > p_now;
  IF NOT FOUND OR v_link.project_id IS DISTINCT FROM p_project_id THEN
    RETURN;
  END IF;

  SELECT * INTO v_project FROM projects WHERE id = p_project_id;
  IF NOT FOUND OR v_project.visibility = 'PRIVATE' THEN
    RETURN;
  END IF;

  SELECT * INTO v_existing
    FROM join_requests
   WHERE project_id = p_project_id
     AND user_id = p_user_id
     AND status = 'PENDING';
  IF FOUND THEN
    RETURN NEXT v_existing;
    RETURN;
  END IF;

  INSERT INTO join_requests (
    id, project_id, user_id, message, status, created_at, decided_at, decided_by_user_id
  ) VALUES (
    p_id, p_project_id, p_user_id, COALESCE(p_message, ''), 'PENDING', p_created_at, NULL, NULL
  )
  RETURNING * INTO v_existing;
  RETURN NEXT v_existing;
END;
$$;

CREATE OR REPLACE FUNCTION lookup_join_request_by_id(p_id text)
RETURNS SETOF join_requests
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM join_requests WHERE id = p_id
$$;

-- Requesters are not yet members, so insert_user_notification denies
-- maintainer fan-out. This DEFINER is gated on a PENDING request (or
-- existing membership) for the current actor.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION notify_project_maintainers(
  p_project_id text,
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
  IF current_app_user() IS NULL THEN
    RAISE EXCEPTION 'notification insert denied' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    is_project_member(p_project_id)
    OR EXISTS (
      SELECT 1 FROM join_requests
      WHERE project_id = p_project_id
        AND user_id = current_app_user()
        AND status = 'PENDING'
    )
  ) THEN
    RAISE EXCEPTION 'notification insert denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO notifications (id, user_id, title, body, read, created_at)
  SELECT
    'ntf_' || encode(gen_random_bytes(16), 'hex'),
    m.user_id,
    p_title,
    p_body,
    false,
    p_created_at
  FROM project_members m
  WHERE m.project_id = p_project_id
    AND m.role IN ('OWNER', 'ADMIN', 'MAINTAINER');
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants (least privilege; no PUBLIC execute on DEFINER helpers)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON project_join_links TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON join_requests TO app_user;

REVOKE ALL ON FUNCTION invite_is_live(bigint, bigint, bigint, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invite_is_live(bigint, bigint, bigint, bigint, text) TO app_user;

REVOKE ALL ON FUNCTION has_matching_project_invite(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION has_matching_project_invite(text, text) TO app_user;

REVOKE ALL ON FUNCTION can_view_project(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_view_project(text) TO app_user;

REVOKE ALL ON FUNCTION lookup_project_by_join_link(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_project_by_join_link(text, bigint) TO app_user;

REVOKE ALL ON FUNCTION join_project_by_link(text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION join_project_by_link(text, text, bigint, bigint) TO app_user;

REVOKE ALL ON FUNCTION insert_join_request_via_link(text, text, text, text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION insert_join_request_via_link(text, text, text, text, text, bigint, bigint) TO app_user;

REVOKE ALL ON FUNCTION lookup_join_request_by_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_join_request_by_id(text) TO app_user;

REVOKE ALL ON FUNCTION notify_project_maintainers(text, text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notify_project_maintainers(text, text, text, bigint) TO app_user;
