-- RLS: enable on every tenant table, helper functions, app_user role, per-table policies.
-- Semantics mirror packages/domain/src/visibility.ts plus Wave 1 org-member project SELECT:
--   PUBLIC (non-DRAFT) readable by all
--   UNLISTED not enumerable (members / owning-org members / platform admin only)
--   PRIVATE members-only for content; owning-org members may SELECT the project row
--     (billing-admin gets project.view, NOT channel.read — ORG-04)
-- Writes are backstops (own rows / project members). App-layer requireCap stays primary.
--
-- Operational tables (outbox, webhook_deliveries, emails): RLS enabled with open
-- app_user policies so background jobs with an empty GUC still work. Documented here
-- as operational, not tenant-data isolation.
--
-- treasury_entries: not created (ledger is credit_ledger; models have no separate table).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS
      PASSWORD 'app_user';
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_user', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO app_user;

CREATE OR REPLACE FUNCTION current_app_user() RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(btrim(current_setting('app.user_id', true)), '');
$$;

CREATE OR REPLACE FUNCTION is_project_member(p_project_id text) RETURNS boolean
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
  );
$$;

CREATE OR REPLACE FUNCTION is_org_member(p_org_id text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_org_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM org_members
    WHERE organization_id = p_org_id
      AND user_id = current_app_user()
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
        OR (p.organization_id IS NOT NULL AND is_org_member(p.organization_id))
        OR EXISTS (
          SELECT 1 FROM users u
          WHERE u.id = current_app_user() AND u.is_platform_admin
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION current_app_user() TO app_user;
GRANT EXECUTE ON FUNCTION is_project_member(text) TO app_user;
GRANT EXECUTE ON FUNCTION is_org_member(text) TO app_user;
GRANT EXECUTE ON FUNCTION can_view_project(text) TO app_user;

-- ---------------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposal_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposal_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE build_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE runners ENABLE ROW LEVEL SECURITY;
ALTER TABLE pledges ENABLE ROW LEVEL SECURITY;
ALTER TABLE manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE run_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pulls ENABLE ROW LEVEL SECURITY;
ALTER TABLE repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE jams ENABLE ROW LEVEL SECURITY;
ALTER TABLE jam_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE jam_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE jam_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE jam_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- users: own row always; authenticated may read profiles
-- ---------------------------------------------------------------------------
CREATE POLICY users_select ON users FOR SELECT USING (
  id = current_app_user() OR current_app_user() IS NOT NULL
);
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (
  current_app_user() IS NOT NULL AND id = current_app_user()
);
CREATE POLICY users_update ON users FOR UPDATE USING (id = current_app_user())
  WITH CHECK (id = current_app_user());
CREATE POLICY users_delete ON users FOR DELETE USING (id = current_app_user());

-- ---------------------------------------------------------------------------
-- sessions: own rows
-- ---------------------------------------------------------------------------
CREATE POLICY sessions_select ON sessions FOR SELECT USING (user_id = current_app_user());
CREATE POLICY sessions_insert ON sessions FOR INSERT WITH CHECK (user_id = current_app_user());
CREATE POLICY sessions_update ON sessions FOR UPDATE USING (user_id = current_app_user())
  WITH CHECK (user_id = current_app_user());
CREATE POLICY sessions_delete ON sessions FOR DELETE USING (user_id = current_app_user());

-- ---------------------------------------------------------------------------
-- organizations / org_members: org members only
-- ---------------------------------------------------------------------------
CREATE POLICY organizations_select ON organizations FOR SELECT USING (is_org_member(id));
CREATE POLICY organizations_insert ON organizations FOR INSERT WITH CHECK (current_app_user() IS NOT NULL);
CREATE POLICY organizations_update ON organizations FOR UPDATE USING (is_org_member(id));
CREATE POLICY organizations_delete ON organizations FOR DELETE USING (is_org_member(id));

CREATE POLICY org_members_select ON org_members FOR SELECT USING (is_org_member(organization_id));
CREATE POLICY org_members_insert ON org_members FOR INSERT WITH CHECK (is_org_member(organization_id));
CREATE POLICY org_members_update ON org_members FOR UPDATE USING (is_org_member(organization_id));
CREATE POLICY org_members_delete ON org_members FOR DELETE USING (is_org_member(organization_id));

-- ---------------------------------------------------------------------------
-- projects: PUBLIC readable; UNLISTED/PRIVATE via membership or owning org
-- ---------------------------------------------------------------------------
CREATE POLICY projects_select ON projects FOR SELECT USING (
  (visibility = 'PUBLIC' AND status <> 'DRAFT')
  OR is_project_member(id)
  OR (organization_id IS NOT NULL AND is_org_member(organization_id))
  OR EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user() AND u.is_platform_admin
  )
);
CREATE POLICY projects_insert ON projects FOR INSERT WITH CHECK (
  current_app_user() IS NOT NULL AND owner_user_id = current_app_user()
);
CREATE POLICY projects_update ON projects FOR UPDATE USING (is_project_member(id));
CREATE POLICY projects_delete ON projects FOR DELETE USING (is_project_member(id));

-- ---------------------------------------------------------------------------
-- project_members / invites / follows
-- ---------------------------------------------------------------------------
CREATE POLICY project_members_select ON project_members FOR SELECT USING (can_view_project(project_id));
CREATE POLICY project_members_insert ON project_members FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY project_members_update ON project_members FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY project_members_delete ON project_members FOR DELETE USING (is_project_member(project_id));

CREATE POLICY invites_select ON invites FOR SELECT USING (is_project_member(project_id));
CREATE POLICY invites_insert ON invites FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY invites_update ON invites FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY invites_delete ON invites FOR DELETE USING (is_project_member(project_id));

CREATE POLICY follows_select ON follows FOR SELECT USING (
  user_id = current_app_user() OR can_view_project(project_id)
);
CREATE POLICY follows_insert ON follows FOR INSERT WITH CHECK (user_id = current_app_user());
CREATE POLICY follows_update ON follows FOR UPDATE USING (user_id = current_app_user());
CREATE POLICY follows_delete ON follows FOR DELETE USING (user_id = current_app_user());

-- ---------------------------------------------------------------------------
-- Project content: visible iff parent is visible AND (PUBLIC or project member).
-- Org billing-admin can see a PRIVATE project row but not channels/messages/tasks.
-- ---------------------------------------------------------------------------
CREATE POLICY channels_select ON channels FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY channels_insert ON channels FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY channels_update ON channels FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY channels_delete ON channels FOR DELETE USING (is_project_member(project_id));

CREATE POLICY messages_select ON messages FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY messages_insert ON messages FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY messages_update ON messages FOR UPDATE USING (
  is_project_member(project_id) OR author_user_id = current_app_user()
);
CREATE POLICY messages_delete ON messages FOR DELETE USING (
  is_project_member(project_id) OR author_user_id = current_app_user()
);

CREATE POLICY proposals_select ON proposals FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY proposals_insert ON proposals FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY proposals_update ON proposals FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY proposals_delete ON proposals FOR DELETE USING (is_project_member(project_id));

CREATE POLICY proposal_options_select ON proposal_options FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM proposals pr
    WHERE pr.id = proposal_id
      AND can_view_project(pr.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = pr.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(pr.project_id)
      )
  )
);
CREATE POLICY proposal_options_insert ON proposal_options FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);
CREATE POLICY proposal_options_update ON proposal_options FOR UPDATE USING (
  EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);
CREATE POLICY proposal_options_delete ON proposal_options FOR DELETE USING (
  EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);

CREATE POLICY votes_select ON votes FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM proposals pr
    WHERE pr.id = proposal_id
      AND can_view_project(pr.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = pr.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(pr.project_id)
      )
  )
);
CREATE POLICY votes_insert ON votes FOR INSERT WITH CHECK (
  user_id = current_app_user()
  AND EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);
CREATE POLICY votes_update ON votes FOR UPDATE USING (user_id = current_app_user());
CREATE POLICY votes_delete ON votes FOR DELETE USING (user_id = current_app_user());

CREATE POLICY proposal_revisions_select ON proposal_revisions FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM proposals pr
    WHERE pr.id = proposal_id
      AND can_view_project(pr.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = pr.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(pr.project_id)
      )
  )
);
CREATE POLICY proposal_revisions_insert ON proposal_revisions FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);
CREATE POLICY proposal_revisions_update ON proposal_revisions FOR UPDATE USING (
  EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);
CREATE POLICY proposal_revisions_delete ON proposal_revisions FOR DELETE USING (
  EXISTS (SELECT 1 FROM proposals pr WHERE pr.id = proposal_id AND is_project_member(pr.project_id))
);

CREATE POLICY tasks_select ON tasks FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY tasks_insert ON tasks FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY tasks_update ON tasks FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY tasks_delete ON tasks FOR DELETE USING (is_project_member(project_id));

CREATE POLICY task_revisions_select ON task_revisions FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM tasks t
    WHERE t.id = task_id
      AND can_view_project(t.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = t.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(t.project_id)
      )
  )
);
CREATE POLICY task_revisions_insert ON task_revisions FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND is_project_member(t.project_id))
);
CREATE POLICY task_revisions_update ON task_revisions FOR UPDATE USING (
  EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND is_project_member(t.project_id))
);
CREATE POLICY task_revisions_delete ON task_revisions FOR DELETE USING (
  EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND is_project_member(t.project_id))
);

CREATE POLICY build_slots_select ON build_slots FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY build_slots_insert ON build_slots FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY build_slots_update ON build_slots FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY build_slots_delete ON build_slots FOR DELETE USING (is_project_member(project_id));

CREATE POLICY runners_select ON runners FOR SELECT USING (
  owner_user_id = current_app_user()
  OR (
    project_id IS NOT NULL
    AND can_view_project(project_id)
    AND (
      EXISTS (
        SELECT 1 FROM projects p
        WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
      )
      OR is_project_member(project_id)
    )
  )
);
CREATE POLICY runners_insert ON runners FOR INSERT WITH CHECK (
  owner_user_id = current_app_user()
  OR (project_id IS NOT NULL AND is_project_member(project_id))
);
CREATE POLICY runners_update ON runners FOR UPDATE USING (
  owner_user_id = current_app_user()
  OR (project_id IS NOT NULL AND is_project_member(project_id))
);
CREATE POLICY runners_delete ON runners FOR DELETE USING (
  owner_user_id = current_app_user()
  OR (project_id IS NOT NULL AND is_project_member(project_id))
);

CREATE POLICY pledges_select ON pledges FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY pledges_insert ON pledges FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY pledges_update ON pledges FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY pledges_delete ON pledges FOR DELETE USING (is_project_member(project_id));

CREATE POLICY manifests_select ON manifests FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM leases l
    JOIN runs r ON r.id = l.run_id
    WHERE l.manifest_id = manifests.id
      AND can_view_project(r.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = r.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(r.project_id)
      )
  )
);
CREATE POLICY manifests_insert ON manifests FOR INSERT WITH CHECK (current_app_user() IS NOT NULL);
CREATE POLICY manifests_update ON manifests FOR UPDATE USING (current_app_user() IS NOT NULL);
CREATE POLICY manifests_delete ON manifests FOR DELETE USING (current_app_user() IS NOT NULL);

CREATE POLICY runs_select ON runs FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY runs_insert ON runs FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY runs_update ON runs FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY runs_delete ON runs FOR DELETE USING (is_project_member(project_id));

CREATE POLICY leases_select ON leases FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM runs r
    WHERE r.id = run_id
      AND can_view_project(r.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = r.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(r.project_id)
      )
  )
);
CREATE POLICY leases_insert ON leases FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM runs r WHERE r.id = run_id AND is_project_member(r.project_id))
);
CREATE POLICY leases_update ON leases FOR UPDATE USING (
  EXISTS (SELECT 1 FROM runs r WHERE r.id = run_id AND is_project_member(r.project_id))
);
CREATE POLICY leases_delete ON leases FOR DELETE USING (
  EXISTS (SELECT 1 FROM runs r WHERE r.id = run_id AND is_project_member(r.project_id))
);

CREATE POLICY run_events_select ON run_events FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM runs r
    WHERE r.id = run_id
      AND can_view_project(r.project_id)
      AND (
        EXISTS (
          SELECT 1 FROM projects p
          WHERE p.id = r.project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
        )
        OR is_project_member(r.project_id)
      )
  )
);
CREATE POLICY run_events_insert ON run_events FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM runs r WHERE r.id = run_id AND is_project_member(r.project_id))
);
CREATE POLICY run_events_update ON run_events FOR UPDATE USING (
  EXISTS (SELECT 1 FROM runs r WHERE r.id = run_id AND is_project_member(r.project_id))
);
CREATE POLICY run_events_delete ON run_events FOR DELETE USING (
  EXISTS (SELECT 1 FROM runs r WHERE r.id = run_id AND is_project_member(r.project_id))
);

CREATE POLICY pulls_select ON pulls FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY pulls_insert ON pulls FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY pulls_update ON pulls FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY pulls_delete ON pulls FOR DELETE USING (is_project_member(project_id));

CREATE POLICY repositories_select ON repositories FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY repositories_insert ON repositories FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY repositories_update ON repositories FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY repositories_delete ON repositories FOR DELETE USING (is_project_member(project_id));

CREATE POLICY releases_select ON releases FOR SELECT USING (
  can_view_project(project_id)
  AND (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
    )
    OR is_project_member(project_id)
  )
);
CREATE POLICY releases_insert ON releases FOR INSERT WITH CHECK (is_project_member(project_id));
CREATE POLICY releases_update ON releases FOR UPDATE USING (is_project_member(project_id));
CREATE POLICY releases_delete ON releases FOR DELETE USING (is_project_member(project_id));

-- ---------------------------------------------------------------------------
-- Entitlements / treasury
-- ---------------------------------------------------------------------------
CREATE POLICY entitlement_grants_select ON entitlement_grants FOR SELECT USING (
  (subject_type = 'user' AND subject_id = current_app_user())
  OR (subject_type = 'project' AND can_view_project(subject_id))
  OR (subject_type = 'organization' AND is_org_member(subject_id))
);
CREATE POLICY entitlement_grants_insert ON entitlement_grants FOR INSERT WITH CHECK (
  current_app_user() IS NOT NULL
);
CREATE POLICY entitlement_grants_update ON entitlement_grants FOR UPDATE USING (
  current_app_user() IS NOT NULL
);
CREATE POLICY entitlement_grants_delete ON entitlement_grants FOR DELETE USING (
  current_app_user() IS NOT NULL
);

CREATE POLICY credit_accounts_select ON credit_accounts FOR SELECT USING (
  (owner_type = 'project' AND can_view_project(owner_id))
  OR (owner_type = 'organization' AND is_org_member(owner_id))
);
CREATE POLICY credit_accounts_insert ON credit_accounts FOR INSERT WITH CHECK (
  (owner_type = 'project' AND is_project_member(owner_id))
  OR (owner_type = 'organization' AND is_org_member(owner_id))
);
CREATE POLICY credit_accounts_update ON credit_accounts FOR UPDATE USING (
  (owner_type = 'project' AND is_project_member(owner_id))
  OR (owner_type = 'organization' AND is_org_member(owner_id))
);
CREATE POLICY credit_accounts_delete ON credit_accounts FOR DELETE USING (
  (owner_type = 'project' AND is_project_member(owner_id))
  OR (owner_type = 'organization' AND is_org_member(owner_id))
);

CREATE POLICY credit_ledger_select ON credit_ledger FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM credit_accounts a
    WHERE a.id = account_id
      AND (
        (a.owner_type = 'project' AND can_view_project(a.owner_id))
        OR (a.owner_type = 'organization' AND is_org_member(a.owner_id))
      )
  )
);
CREATE POLICY credit_ledger_insert ON credit_ledger FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM credit_accounts a
    WHERE a.id = account_id
      AND (
        (a.owner_type = 'project' AND is_project_member(a.owner_id))
        OR (a.owner_type = 'organization' AND is_org_member(a.owner_id))
      )
  )
);
-- No UPDATE/DELETE policies: credit_ledger is append-only (TRES-01).

CREATE OR REPLACE FUNCTION deny_credit_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'credit_ledger is append-only';
END;
$$;

DROP TRIGGER IF EXISTS credit_ledger_no_update ON credit_ledger;
CREATE TRIGGER credit_ledger_no_update
  BEFORE UPDATE OR DELETE ON credit_ledger
  FOR EACH ROW EXECUTE FUNCTION deny_credit_ledger_mutation();

-- ---------------------------------------------------------------------------
-- notifications: own rows
-- ---------------------------------------------------------------------------
CREATE POLICY notifications_select ON notifications FOR SELECT USING (user_id = current_app_user());
CREATE POLICY notifications_insert ON notifications FOR INSERT WITH CHECK (
  user_id = current_app_user() OR current_app_user() IS NOT NULL
);
CREATE POLICY notifications_update ON notifications FOR UPDATE USING (user_id = current_app_user());
CREATE POLICY notifications_delete ON notifications FOR DELETE USING (user_id = current_app_user());

-- ---------------------------------------------------------------------------
-- Jams: public gallery reads; authenticated writes (app layer is the guard)
-- ---------------------------------------------------------------------------
CREATE POLICY jams_select ON jams FOR SELECT USING (true);
CREATE POLICY jams_insert ON jams FOR INSERT WITH CHECK (current_app_user() IS NOT NULL);
CREATE POLICY jams_update ON jams FOR UPDATE USING (sponsor_user_id = current_app_user());
CREATE POLICY jams_delete ON jams FOR DELETE USING (sponsor_user_id = current_app_user());

CREATE POLICY jam_tracks_select ON jam_tracks FOR SELECT USING (true);
CREATE POLICY jam_tracks_insert ON jam_tracks FOR INSERT WITH CHECK (current_app_user() IS NOT NULL);
CREATE POLICY jam_tracks_update ON jam_tracks FOR UPDATE USING (current_app_user() IS NOT NULL);
CREATE POLICY jam_tracks_delete ON jam_tracks FOR DELETE USING (current_app_user() IS NOT NULL);

CREATE POLICY jam_teams_select ON jam_teams FOR SELECT USING (true);
CREATE POLICY jam_teams_insert ON jam_teams FOR INSERT WITH CHECK (current_app_user() IS NOT NULL);
CREATE POLICY jam_teams_update ON jam_teams FOR UPDATE USING (current_app_user() IS NOT NULL);
CREATE POLICY jam_teams_delete ON jam_teams FOR DELETE USING (current_app_user() IS NOT NULL);

CREATE POLICY jam_submissions_select ON jam_submissions FOR SELECT USING (true);
CREATE POLICY jam_submissions_insert ON jam_submissions FOR INSERT WITH CHECK (current_app_user() IS NOT NULL);
CREATE POLICY jam_submissions_update ON jam_submissions FOR UPDATE USING (current_app_user() IS NOT NULL);
CREATE POLICY jam_submissions_delete ON jam_submissions FOR DELETE USING (current_app_user() IS NOT NULL);

CREATE POLICY jam_scores_select ON jam_scores FOR SELECT USING (true);
CREATE POLICY jam_scores_insert ON jam_scores FOR INSERT WITH CHECK (judge_user_id = current_app_user());
CREATE POLICY jam_scores_update ON jam_scores FOR UPDATE USING (judge_user_id = current_app_user());
CREATE POLICY jam_scores_delete ON jam_scores FOR DELETE USING (judge_user_id = current_app_user());

-- ---------------------------------------------------------------------------
-- Operational tables (RLS on, open to app_user — documented)
-- ---------------------------------------------------------------------------
CREATE POLICY webhook_deliveries_all ON webhook_deliveries FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY outbox_all ON outbox FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY emails_all ON emails FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY audit_log_select ON audit_log FOR SELECT USING (
  actor_user_id = current_app_user()
  OR EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = current_app_user() AND u.is_platform_admin
  )
);
CREATE POLICY audit_log_insert ON audit_log FOR INSERT WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
REVOKE UPDATE, DELETE ON credit_ledger FROM app_user;
