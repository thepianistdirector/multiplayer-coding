CREATE TABLE source_control_identities (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_user_id text NOT NULL,
  provider_node_id text NOT NULL,
  login text NOT NULL,
  created_at bigint NOT NULL,
  refreshed_at bigint NOT NULL
);
CREATE UNIQUE INDEX source_control_identities_provider_user_idx
  ON source_control_identities (provider, provider_user_id);
CREATE UNIQUE INDEX source_control_identities_user_provider_idx
  ON source_control_identities (user_id, provider);

CREATE TABLE github_connection_states (
  id text PRIMARY KEY,
  state_hash text NOT NULL UNIQUE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  project_id text REFERENCES projects (id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  consumed_at bigint
);

CREATE TABLE github_repository_candidates (
  id text PRIMARY KEY,
  connection_id text NOT NULL REFERENCES github_connection_states (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  installation_id bigint NOT NULL,
  installation_account_id bigint NOT NULL,
  installation_account_node_id text NOT NULL,
  installation_account_login text NOT NULL,
  repository_id bigint NOT NULL,
  repository_node_id text NOT NULL,
  name text NOT NULL,
  full_name text NOT NULL,
  owner_id bigint NOT NULL,
  owner_node_id text NOT NULL,
  owner_login text NOT NULL,
  html_url text NOT NULL,
  default_branch text NOT NULL,
  permissions jsonb,
  expires_at bigint NOT NULL,
  UNIQUE (connection_id, installation_id, repository_id)
);

ALTER TABLE repositories
  ADD COLUMN provider text,
  ADD COLUMN installation_id bigint,
  ADD COLUMN provider_repository_id text,
  ADD COLUMN repository_node_id text,
  ADD COLUMN owner_provider_id text,
  ADD COLUMN owner_node_id text,
  ADD COLUMN owner_login text,
  ADD COLUMN full_name text,
  ADD COLUMN html_url text,
  ADD COLUMN default_branch text,
  ADD COLUMN visibility text,
  ADD COLUMN license_key text,
  ADD COLUMN license_name text,
  ADD COLUMN license_spdx text,
  ADD COLUMN license_html_url text,
  ADD COLUMN license_path text,
  ADD COLUMN connected_by_user_id text REFERENCES users (id),
  ADD COLUMN refreshed_at bigint;

CREATE UNIQUE INDEX repositories_connected_project_idx
  ON repositories (project_id)
  WHERE provider IS NOT NULL;

ALTER TABLE source_control_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_control_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE github_connection_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE github_connection_states FORCE ROW LEVEL SECURITY;
ALTER TABLE github_repository_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE github_repository_candidates FORCE ROW LEVEL SECURITY;

CREATE POLICY source_control_identities_service_all ON source_control_identities
  FOR ALL TO app_service USING (true) WITH CHECK (true);
CREATE POLICY github_connection_states_service_all ON github_connection_states
  FOR ALL TO app_service USING (true) WITH CHECK (true);
CREATE POLICY github_repository_candidates_service_all ON github_repository_candidates
  FOR ALL TO app_service USING (true) WITH CHECK (true);

REVOKE ALL ON source_control_identities, github_connection_states, github_repository_candidates
  FROM PUBLIC, app_user;
GRANT SELECT, INSERT, UPDATE ON source_control_identities TO app_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON github_connection_states TO app_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON github_repository_candidates TO app_service;
