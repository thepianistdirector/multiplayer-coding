-- Generated schema mirroring packages/server/src/models.ts plus Wave 1 inventory extras.
-- IDs stay text (usr_*, proj_*, …). Timestamps are epoch milliseconds (bigint).
-- Outbox lives here (no 0003_outbox.sql).
-- _migrations (created by the migrator) is a global bookkeeping table and is RLS-exempt.

CREATE TABLE users (
  id text PRIMARY KEY,
  email text NOT NULL,
  username text NOT NULL,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  bio text NOT NULL DEFAULT '',
  locale text NOT NULL DEFAULT 'en',
  is_platform_admin boolean NOT NULL DEFAULT false,
  is_jam_host boolean NOT NULL DEFAULT false,
  created_at bigint NOT NULL
);
CREATE UNIQUE INDEX users_email_idx ON users (email);
CREATE UNIQUE INDEX users_username_idx ON users (username);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE UNIQUE INDEX sessions_token_idx ON sessions (token);

CREATE TABLE organizations (
  id text PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  billing_account_id text NOT NULL,
  created_at bigint NOT NULL
);
CREATE UNIQUE INDEX organizations_slug_idx ON organizations (slug);

CREATE TABLE org_members (
  organization_id text NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role text NOT NULL,
  PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE projects (
  id text PRIMARY KEY,
  organization_id text REFERENCES organizations (id) ON DELETE SET NULL,
  owner_user_id text NOT NULL REFERENCES users (id),
  slug text NOT NULL,
  name text NOT NULL,
  tagline text NOT NULL,
  description_markdown text NOT NULL,
  visibility text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  license_spdx text,
  cover_object_key text,
  category text NOT NULL DEFAULT 'tools',
  created_at bigint NOT NULL,
  archived_at bigint
);
CREATE UNIQUE INDEX projects_slug_idx ON projects (slug);

CREATE TABLE project_members (
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role text NOT NULL,
  sponsored boolean NOT NULL DEFAULT false,
  created_at bigint NOT NULL,
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE invites (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL,
  token text NOT NULL,
  created_at bigint NOT NULL
);
CREATE UNIQUE INDEX invites_token_idx ON invites (token);

CREATE TABLE follows (
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE channels (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  name text NOT NULL,
  topic text NOT NULL DEFAULT '',
  kind text NOT NULL
);

CREATE TABLE messages (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  channel_id text NOT NULL REFERENCES channels (id) ON DELETE CASCADE,
  author_user_id text REFERENCES users (id) ON DELETE SET NULL,
  author_type text NOT NULL,
  body text NOT NULL,
  created_at bigint NOT NULL,
  deleted_at bigint,
  nonce text NOT NULL
);

CREATE TABLE proposals (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  author_user_id text NOT NULL REFERENCES users (id),
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  created_at bigint NOT NULL
);

CREATE TABLE proposal_options (
  id text PRIMARY KEY,
  proposal_id text NOT NULL REFERENCES proposals (id) ON DELETE CASCADE,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE votes (
  proposal_id text NOT NULL REFERENCES proposals (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  option text NOT NULL,
  PRIMARY KEY (proposal_id, user_id)
);

CREATE TABLE proposal_revisions (
  id text PRIMARY KEY,
  proposal_id text NOT NULL REFERENCES proposals (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE tasks (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL,
  revision integer NOT NULL,
  revision_id text NOT NULL,
  revision_hash text NOT NULL,
  fields jsonb NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE task_revisions (
  id text PRIMARY KEY,
  task_id text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  revision_hash text NOT NULL,
  fields jsonb NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE build_slots (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL,
  task_id text REFERENCES tasks (id) ON DELETE SET NULL,
  created_at bigint NOT NULL
);

CREATE TABLE runners (
  id text PRIMARY KEY,
  ownership text NOT NULL,
  owner_user_id text REFERENCES users (id) ON DELETE SET NULL,
  project_id text REFERENCES projects (id) ON DELETE SET NULL,
  name text NOT NULL,
  status text NOT NULL,
  public_key text NOT NULL,
  pairing_code_hash text,
  created_at bigint NOT NULL
);

CREATE TABLE pledges (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  task_id text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  task_revision_hash text NOT NULL,
  runner_id text NOT NULL REFERENCES runners (id),
  contributor_id text NOT NULL REFERENCES users (id),
  adapter text NOT NULL,
  capability_label text NOT NULL,
  max_duration_ms bigint NOT NULL,
  max_attempts integer NOT NULL,
  auto_start boolean NOT NULL DEFAULT false,
  workspace_write boolean NOT NULL DEFAULT false,
  network_policy text NOT NULL,
  status text NOT NULL,
  signature text NOT NULL,
  expires_at bigint NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE manifests (
  id text PRIMARY KEY,
  digest text NOT NULL,
  manifest jsonb NOT NULL
);

CREATE TABLE runs (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  task_id text NOT NULL REFERENCES tasks (id),
  pledge_id text NOT NULL REFERENCES pledges (id),
  runner_id text NOT NULL REFERENCES runners (id),
  status text NOT NULL,
  branch text,
  pull_request_id text,
  checkpoint text,
  created_at bigint NOT NULL
);

CREATE TABLE leases (
  id text PRIMARY KEY,
  pledge_id text NOT NULL REFERENCES pledges (id) ON DELETE CASCADE,
  run_id text NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  runner_id text NOT NULL REFERENCES runners (id),
  manifest_id text NOT NULL REFERENCES manifests (id),
  manifest_digest text NOT NULL,
  token_hash text NOT NULL,
  expires_at bigint NOT NULL,
  claimed_at bigint,
  revoked_at bigint
);

CREATE TABLE run_events (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  seq integer NOT NULL,
  type text NOT NULL,
  body text NOT NULL,
  created_at bigint NOT NULL
);
CREATE UNIQUE INDEX run_events_run_seq_idx ON run_events (run_id, seq);

CREATE TABLE pulls (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  number integer NOT NULL,
  title text NOT NULL,
  draft boolean NOT NULL DEFAULT true,
  state text NOT NULL,
  html_url text NOT NULL
);

CREATE TABLE repositories (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  name text NOT NULL,
  external_id text,
  created_at bigint NOT NULL
);

CREATE TABLE releases (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  title text NOT NULL,
  tag text NOT NULL,
  body text NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE entitlement_grants (
  id text PRIMARY KEY,
  source text NOT NULL,
  plan_key text NOT NULL,
  key text NOT NULL,
  value jsonb NOT NULL,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  starts_at bigint NOT NULL,
  expires_at bigint,
  priority integer NOT NULL
);

CREATE TABLE credit_accounts (
  id text PRIMARY KEY,
  owner_type text NOT NULL,
  owner_id text NOT NULL,
  balance_micro bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX credit_accounts_owner_idx ON credit_accounts (owner_type, owner_id);

CREATE TABLE credit_ledger (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES credit_accounts (id) ON DELETE CASCADE,
  amount_micro bigint NOT NULL,
  reason text NOT NULL,
  created_at bigint NOT NULL,
  actor_user_id text REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE notifications (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at bigint NOT NULL
);

CREATE TABLE jams (
  id text PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  starts_at bigint NOT NULL,
  ends_at bigint NOT NULL,
  sponsor_user_id text NOT NULL REFERENCES users (id)
);
CREATE UNIQUE INDEX jams_slug_idx ON jams (slug);

CREATE TABLE jam_tracks (
  id text PRIMARY KEY,
  jam_id text NOT NULL REFERENCES jams (id) ON DELETE CASCADE,
  name text NOT NULL
);

CREATE TABLE jam_teams (
  id text PRIMARY KEY,
  jam_id text NOT NULL REFERENCES jams (id) ON DELETE CASCADE,
  name text NOT NULL,
  project_id text NOT NULL REFERENCES projects (id)
);

CREATE TABLE jam_submissions (
  id text PRIMARY KEY,
  jam_id text NOT NULL REFERENCES jams (id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES jam_teams (id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects (id),
  title text NOT NULL,
  demo_url text NOT NULL,
  release_id text
);

CREATE TABLE jam_scores (
  submission_id text NOT NULL REFERENCES jam_submissions (id) ON DELETE CASCADE,
  judge_user_id text NOT NULL REFERENCES users (id),
  score integer NOT NULL,
  rubric text NOT NULL,
  PRIMARY KEY (submission_id, judge_user_id)
);

CREATE TABLE webhook_deliveries (
  id text NOT NULL,
  source text NOT NULL,
  received_at bigint NOT NULL,
  PRIMARY KEY (source, id)
);

CREATE TABLE audit_log (
  id text PRIMARY KEY,
  actor_user_id text REFERENCES users (id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE emails (
  id text PRIMARY KEY,
  to_address text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at bigint NOT NULL,
  sent_at bigint
);

CREATE TABLE outbox (
  id text PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL,
  created_at bigint NOT NULL,
  processed_at bigint,
  attempts integer NOT NULL DEFAULT 0,
  last_error text
);
