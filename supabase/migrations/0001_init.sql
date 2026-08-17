-- MULTIPLAYER v1 schema. SQL is authoritative. Apply with supabase db reset or psql.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create schema if not exists private;
create schema if not exists audit;

create table if not exists profiles (
  id uuid primary key,
  username text not null,
  display_name text not null,
  bio text not null default '',
  locale text not null default 'en',
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  unique (lower(username))
);

create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  billing_account_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists organization_members (
  organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null,
  primary key (organization_id, user_id)
);

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id),
  owner_user_id uuid not null references profiles(id),
  slug text not null unique,
  name text not null,
  tagline text not null,
  description_markdown text not null,
  visibility text not null check (visibility in ('PUBLIC','UNLISTED','PRIVATE')),
  kind text not null,
  status text not null,
  license_spdx text,
  cover_object_key text,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table if not exists project_members (
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null,
  sponsored boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  status text not null,
  revision int not null,
  revision_id uuid not null,
  revision_hash text not null,
  fields jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists build_slots (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  status text not null,
  task_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists runners (
  id uuid primary key default gen_random_uuid(),
  ownership text not null,
  owner_user_id uuid,
  project_id uuid,
  name text not null,
  status text not null,
  public_key text not null,
  created_at timestamptz not null default now()
);

create table if not exists agent_pledges (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  task_id uuid not null,
  task_revision_hash text not null,
  runner_id uuid not null,
  contributor_id uuid not null,
  status text not null,
  signature text not null,
  created_at timestamptz not null default now()
);

create table if not exists execution_leases (
  id uuid primary key default gen_random_uuid(),
  pledge_id uuid not null,
  run_id uuid not null,
  runner_id uuid not null,
  token_hash text not null unique,
  manifest_digest text not null,
  expires_at timestamptz not null,
  claimed_at timestamptz,
  revoked_at timestamptz
);

create table if not exists execution_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  task_id uuid not null,
  pledge_id uuid not null,
  runner_id uuid not null,
  status text not null,
  checkpoint text,
  created_at timestamptz not null default now()
);

create table if not exists entitlement_grants (
  id uuid primary key,
  source text not null,
  plan_key text not null,
  key text not null,
  value jsonb not null,
  subject_type text not null,
  subject_id text not null,
  starts_at timestamptz not null,
  expires_at timestamptz,
  priority int not null
);

create table if not exists credit_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null,
  owner_id text not null,
  balance_micro bigint not null default 0 check (balance_micro >= 0)
);

create table if not exists credit_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references credit_accounts(id),
  amount_micro bigint not null,
  reason text not null,
  created_at timestamptz not null default now(),
  actor_user_id uuid
);

create index if not exists build_slots_active_idx on build_slots (project_id) where status in ('ACTIVE','PAUSED','IN_REVIEW');
create index if not exists tasks_project_status_idx on tasks (project_id, status, created_at desc);
create index if not exists projects_name_trgm on projects using gin (name gin_trgm_ops);

alter table projects enable row level security;
alter table project_members enable row level security;
alter table tasks enable row level security;
alter table agent_pledges enable row level security;
alter table execution_runs enable row level security;

create or replace function public.is_project_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from project_members
    where project_id = pid and user_id = auth.uid()
  );
$$;

-- PUBLIC (non-draft) is discoverable. UNLISTED and PRIVATE require owner or membership.
-- Do not use `visibility <> 'PRIVATE'`; that would leak UNLISTED to everyone.
create policy projects_select on projects for select using (
  (visibility = 'PUBLIC' and status <> 'DRAFT')
  or owner_user_id = auth.uid()
  or public.is_project_member(id)
);
