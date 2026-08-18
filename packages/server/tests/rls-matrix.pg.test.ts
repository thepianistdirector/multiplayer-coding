import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appDatabaseUrl, createPool, migrate, TENANT_TABLES } from '@multiplayer/db';
import type { Pool, PoolClient } from 'pg';
import { ensureTestDatabase, requiredDatabaseUrl, resetPgTables } from './helpers/test-app.js';

const enabled = process.env.TEST_PG === '1';

const IDS = {
  owner: 'usr_owner',
  member: 'usr_member',
  outsider: 'usr_outsider',
  billing: 'usr_billing',
  org: 'org_aster',
  aster: 'prj_aster',
  public: 'prj_public',
  unlisted: 'prj_unlisted',
  unlistedOrg: 'prj_unlisted_org',
  ownerGrant: 'grn_owner',
  asterChannel: 'chn_aster',
  publicChannel: 'chn_public',
  asterMessage: 'msg_aster',
  publicMessage: 'msg_public',
  asterTask: 'tsk_aster',
  publicTask: 'tsk_public',
};

async function asUser<T>(
  pool: Pool,
  userId: string | null,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['app.user_id', userId ?? '']);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    throw error;
  } finally {
    client.release();
  }
}

async function seedMatrix(owner: Pool): Promise<void> {
  const now = Date.now();
  await owner.query(
    `INSERT INTO users (id, email, username, display_name, password_hash, bio, locale, is_platform_admin, is_jam_host, created_at)
     VALUES
       ($1, 'owner@aster.test', 'owner', 'Owner', 'x', '', 'en', false, false, $5),
       ($2, 'member@aster.test', 'member', 'Member', 'x', '', 'en', false, false, $5),
       ($3, 'out@aster.test', 'outsider', 'Outsider', 'x', '', 'en', false, false, $5),
       ($4, 'bill@aster.test', 'billing', 'Billing', 'x', '', 'en', false, false, $5)`,
    [IDS.owner, IDS.member, IDS.outsider, IDS.billing, now],
  );
  await owner.query(
    `INSERT INTO organizations (id, slug, name, billing_account_id, created_at)
     VALUES ($1, 'aster-labs', 'Aster Labs', 'bill_aster', $2)`,
    [IDS.org, now],
  );
  await owner.query(
    `INSERT INTO org_members (organization_id, user_id, role) VALUES
       ($1, $2, 'ORG_OWNER'),
       ($1, $3, 'ORG_BILLING_ADMIN')`,
    [IDS.org, IDS.owner, IDS.billing],
  );
  await owner.query(
    `INSERT INTO projects (
       id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
       visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at
     ) VALUES
       ($1, $4, $5, 'project-aster', 'Project Aster', 'private', 'private', 'PRIVATE', 'PRIVATE_COMMERCIAL', 'ACTIVE', null, null, 'startup', $6, null),
       ($2, null, $5, 'neon-public', 'Neon Public', 'public', 'public', 'PUBLIC', 'OPEN_SOURCE', 'ACTIVE', 'MIT', null, 'games', $6, null),
       ($3, null, $5, 'quiet-unlisted', 'Quiet Unlisted', 'unlisted', 'unlisted', 'UNLISTED', 'OPEN_SOURCE', 'ACTIVE', 'MIT', null, 'tools', $6, null),
       ($7, $4, $5, 'org-unlisted', 'Org Unlisted', 'hidden', 'hidden', 'UNLISTED', 'OPEN_SOURCE', 'ACTIVE', 'MIT', null, 'tools', $6, null)`,
    [IDS.aster, IDS.public, IDS.unlisted, IDS.org, IDS.owner, now, IDS.unlistedOrg],
  );
  await owner.query(
    `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at) VALUES
       ($1, $3, 'OWNER', false, $5),
       ($1, $4, 'MEMBER', false, $5),
       ($2, $3, 'OWNER', false, $5),
       ($6, $3, 'OWNER', false, $5),
       ($7, $3, 'OWNER', false, $5)`,
    [IDS.aster, IDS.public, IDS.owner, IDS.member, now, IDS.unlisted, IDS.unlistedOrg],
  );
  await owner.query(
    `INSERT INTO entitlement_grants (
       id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
     ) VALUES ($1, 'personal_plan', 'personal_free', 'max_personal_runners', '1'::jsonb, 'user', $2, 0, null, 0)`,
    [IDS.ownerGrant, IDS.owner],
  );
  await owner.query(
    `INSERT INTO channels (id, project_id, name, topic, kind) VALUES
       ($1, $3, 'general', 'aster', 'text'),
       ($2, $4, 'general', 'public', 'text')`,
    [IDS.asterChannel, IDS.publicChannel, IDS.aster, IDS.public],
  );
  await owner.query(
    `INSERT INTO messages (id, project_id, channel_id, author_user_id, author_type, body, created_at, deleted_at, nonce)
     VALUES
       ($1, $3, $5, $7, 'HUMAN', 'aster secret', $8, null, 'n1'),
       ($2, $4, $6, $7, 'HUMAN', 'public hello', $8, null, 'n2')`,
    [
      IDS.asterMessage,
      IDS.publicMessage,
      IDS.aster,
      IDS.public,
      IDS.asterChannel,
      IDS.publicChannel,
      IDS.owner,
      now,
    ],
  );
  await owner.query(
    `INSERT INTO tasks (id, project_id, title, status, revision, revision_id, revision_hash, fields, created_at)
     VALUES
       ($1, $3, 'Secret launch', 'READY', 1, 'trev_a', 'hash_a', '{}', $5),
       ($2, $4, 'Public task', 'READY', 1, 'trev_p', 'hash_p', '{}', $5)`,
    [IDS.asterTask, IDS.publicTask, IDS.aster, IDS.public, now],
  );
}

describe.skipIf(!enabled)('RLS matrix (app_user)', () => {
  let owner: Pool;
  let app: Pool;

  beforeAll(async () => {
    const url = await ensureTestDatabase(requiredDatabaseUrl());
    owner = createPool(url);
    await migrate(owner);
    app = createPool(appDatabaseUrl(url));
    const who = await app.query<{ current_user: string }>('SELECT current_user');
    expect(who.rows[0]?.current_user).toBe('app_user');
  });

  beforeEach(async () => {
    await resetPgTables(owner);
    await seedMatrix(owner);
  });

  afterAll(async () => {
    await owner?.end();
    await app?.end();
  });

  async function projectIds(userId: string | null): Promise<string[]> {
    const result = await asUser(app, userId, (client) =>
      client.query<{ id: string }>('SELECT id FROM projects ORDER BY id'),
    );
    return result.rows.map((row) => row.id);
  }

  async function ids(userId: string | null, sql: string): Promise<string[]> {
    const result = await asUser(app, userId, (client) => client.query<{ id: string }>(sql));
    return result.rows.map((row) => row.id);
  }

  it('connects as app_user and has RLS enabled on tenant tables', async () => {
    const who = await app.query<{ current_user: string }>('SELECT current_user');
    expect(who.rows[0]?.current_user).toBe('app_user');
    const existing = await owner.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables
       WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
      [[...TENANT_TABLES]],
    );
    const present = existing.rows.map((row) => row.tablename).sort();
    const rls = await owner.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relname = ANY($1::text[]) AND relkind = 'r'`,
      [present],
    );
    expect(rls.rows.map((row) => row.relname).sort()).toEqual(present);
    expect(rls.rows.every((row) => row.relrowsecurity)).toBe(true);
    expect(rls.rows.every((row) => row.relforcerowsecurity)).toBe(true);
  });

  it('anon sees only PUBLIC projects and their content', async () => {
    expect(await projectIds(null)).toEqual([IDS.public]);
    expect(await ids(null, 'SELECT id FROM channels ORDER BY id')).toEqual([IDS.publicChannel]);
    expect(await ids(null, 'SELECT id FROM messages ORDER BY id')).toEqual([IDS.publicMessage]);
    expect(await ids(null, 'SELECT id FROM tasks ORDER BY id')).toEqual([IDS.publicTask]);
    const orgMembers = await asUser(app, null, (client) =>
      client.query('SELECT user_id FROM org_members'),
    );
    expect(orgMembers.rows).toHaveLength(0);
  });

  it('outsider matches anon for Aster and cannot enumerate UNLISTED', async () => {
    const projects = await projectIds(IDS.outsider);
    expect(projects).toEqual([IDS.public]);
    expect(projects).not.toContain(IDS.unlisted);
    expect(projects).not.toContain(IDS.aster);
    expect(await ids(IDS.outsider, 'SELECT id FROM channels ORDER BY id')).toEqual([IDS.publicChannel]);
    expect(await ids(IDS.outsider, 'SELECT id FROM messages ORDER BY id')).toEqual([IDS.publicMessage]);
    expect(await ids(IDS.outsider, 'SELECT id FROM tasks ORDER BY id')).toEqual([IDS.publicTask]);
    const orgMembers = await asUser(app, IDS.outsider, (client) =>
      client.query('SELECT user_id FROM org_members'),
    );
    expect(orgMembers.rows).toHaveLength(0);
  });

  it('member sees Aster content and still cannot enumerate UNLISTED', async () => {
    const projects = await projectIds(IDS.member);
    expect(projects).toEqual([IDS.aster, IDS.public].sort());
    expect(await ids(IDS.member, 'SELECT id FROM channels ORDER BY id')).toEqual(
      [IDS.asterChannel, IDS.publicChannel].sort(),
    );
    expect(await ids(IDS.member, 'SELECT id FROM messages ORDER BY id')).toEqual(
      [IDS.asterMessage, IDS.publicMessage].sort(),
    );
    expect(await ids(IDS.member, 'SELECT id FROM tasks ORDER BY id')).toEqual(
      [IDS.asterTask, IDS.publicTask].sort(),
    );
    const orgMembers = await asUser(app, IDS.member, (client) =>
      client.query('SELECT user_id FROM org_members'),
    );
    expect(orgMembers.rows).toHaveLength(0);
  });

  it('org billing-admin can see Aster project but not channels, messages, or tasks', async () => {
    const projects = await projectIds(IDS.billing);
    expect(projects).toEqual([IDS.aster, IDS.public].sort());
    expect(await ids(IDS.billing, 'SELECT id FROM channels ORDER BY id')).toEqual([IDS.publicChannel]);
    expect(await ids(IDS.billing, 'SELECT id FROM messages ORDER BY id')).toEqual([IDS.publicMessage]);
    expect(await ids(IDS.billing, 'SELECT id FROM tasks ORDER BY id')).toEqual([IDS.publicTask]);
    const orgMembers = await asUser(app, IDS.billing, (client) =>
      client.query<{ user_id: string }>('SELECT user_id FROM org_members ORDER BY user_id'),
    );
    expect(orgMembers.rows.map((row) => row.user_id)).toEqual([IDS.billing, IDS.owner].sort());
  });

  it('denies INSERT into Aster channels for outsiders and anon', async () => {
    const insert = `INSERT INTO channels (id, project_id, name, topic, kind)
                    VALUES ('chn_hack', $1, 'hack', 'nope', 'text')`;
    await expect(
      asUser(app, null, (client) => client.query(insert, [IDS.aster])),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      asUser(app, IDS.outsider, (client) => client.query(insert, [IDS.aster])),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      asUser(app, IDS.billing, (client) => client.query(insert, [IDS.aster])),
    ).rejects.toThrow(/row-level security/i);
  });

  it('UNLISTED is absent from enumeration except for its project member', async () => {
    expect(await projectIds(null)).not.toContain(IDS.unlisted);
    expect(await projectIds(IDS.outsider)).not.toContain(IDS.unlisted);
    expect(await projectIds(IDS.member)).not.toContain(IDS.unlisted);
    expect(await projectIds(IDS.billing)).not.toContain(IDS.unlisted);
    expect(await projectIds(IDS.owner)).toContain(IDS.unlisted);
  });

  it('org member who is not a project member cannot see an org-owned UNLISTED project', async () => {
    expect(await projectIds(IDS.billing)).toEqual([IDS.aster, IDS.public].sort());
    expect(await projectIds(IDS.member)).toEqual([IDS.aster, IDS.public].sort());
    expect(await projectIds(IDS.outsider)).toEqual([IDS.public]);
    expect(await projectIds(IDS.owner)).toEqual(
      [IDS.aster, IDS.public, IDS.unlisted, IDS.unlistedOrg].sort(),
    );
  });

  it('denies outsider self-insert into project_members and org_members', async () => {
    const now = Date.now();
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
           VALUES ($1, $2, 'MEMBER', false, $3)`,
          [IDS.aster, IDS.outsider, now],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO org_members (organization_id, user_id, role) VALUES ($1, $2, 'ORG_MEMBER')`,
          [IDS.org, IDS.outsider],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('allows PUBLIC self-join as MEMBER and denies self-insert as OWNER of someone else\'s project', async () => {
    const now = Date.now();
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
           VALUES ($1, $2, 'OWNER', false, $3)`,
          [IDS.public, IDS.outsider, now],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
           VALUES ($1, $2, 'OWNER', false, $3)`,
          [IDS.aster, IDS.outsider, now],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    await asUser(app, IDS.outsider, (client) =>
      client.query(
        `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
         VALUES ($1, $2, 'MEMBER', false, $3)`,
        [IDS.public, IDS.outsider, now],
      ),
    );
    const joined = await asUser(app, IDS.outsider, (client) =>
      client.query<{ role: string }>(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
        [IDS.public, IDS.outsider],
      ),
    );
    expect(joined.rows[0]?.role).toBe('MEMBER');
  });

  it('hides password_hash from authenticated SELECT and login-only hash lookup when GUC is set', async () => {
    await expect(
      asUser(app, IDS.outsider, (client) => client.query('SELECT password_hash FROM users')),
    ).rejects.toThrow(/permission denied|password_hash/i);
    const profile = await asUser(app, IDS.outsider, (client) =>
      client.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [IDS.owner]),
    );
    expect(profile.rows[0]?.id).toBe(IDS.owner);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query('SELECT lookup_password_hash_for_login($1)', ['owner@aster.test']),
      ),
    ).rejects.toThrow(/login-only|42501|permission denied/i);
    const lookup = await asUser(app, IDS.outsider, (client) =>
      client.query('SELECT * FROM lookup_user_by_email($1)', ['owner@aster.test']),
    );
    expect(lookup.rows[0]).toBeDefined();
    expect(lookup.rows[0]).not.toHaveProperty('password_hash');
  });

  it('does not let an outsider SELECT another user\'s entitlement grant', async () => {
    const outsider = await asUser(app, IDS.outsider, (client) =>
      client.query<{ id: string }>('SELECT id FROM entitlement_grants WHERE subject_id = $1', [
        IDS.owner,
      ]),
    );
    expect(outsider.rows).toHaveLength(0);
    const own = await asUser(app, IDS.owner, (client) =>
      client.query<{ id: string }>('SELECT id FROM entitlement_grants WHERE subject_id = $1', [
        IDS.owner,
      ]),
    );
    expect(own.rows.map((row) => row.id)).toContain(IDS.ownerGrant);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO entitlement_grants (
             id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
           ) VALUES ('grn_hack', 'personal_plan', 'builder_plus', 'max_personal_runners', '99'::jsonb, 'user', $1, 0, null, 0)`,
          [IDS.outsider],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('denies outsider invalidate_pledge_revision and lock_project_build_slot_quota', async () => {
    const now = Date.now();
    await owner.query(
      `INSERT INTO runners (
         id, ownership, owner_user_id, project_id, name, status, public_key, pairing_code_hash, created_at
       ) VALUES ('rnr_aster', 'PERSONAL', $1, $2, 'box', 'ONLINE', 'pk', null, $3)`,
      [IDS.owner, IDS.aster, now],
    );
    await owner.query(
      `INSERT INTO pledges (
         id, project_id, task_id, task_revision_hash, runner_id, contributor_id, adapter,
         capability_label, max_duration_ms, max_attempts, auto_start, workspace_write,
         network_policy, status, signature, expires_at, created_at
       ) VALUES (
         'plg_aster', $1, $2, 'hash_a', 'rnr_aster', $3, 'simulated', 'sim', 1000, 1, true, true,
         'none', 'ACCEPTED', 'sig', $4, $4
       )`,
      [IDS.aster, IDS.asterTask, IDS.owner, now],
    );

    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query('SELECT invalidate_pledge_revision($1, $2, $3)', [
          'plg_aster',
          'INVALIDATED',
          now,
        ]),
      ),
    ).rejects.toThrow(/not a project member|42501/i);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query('SELECT lock_project_build_slot_quota($1)', [IDS.aster]),
      ),
    ).rejects.toThrow(/not a project member|42501/i);

    await asUser(app, IDS.member, (client) =>
      client.query('SELECT invalidate_pledge_revision($1, $2, $3)', [
        'plg_aster',
        'INVALIDATED',
        now,
      ]),
    );
    const pledge = await owner.query<{ status: string }>('SELECT status FROM pledges WHERE id = $1', [
      'plg_aster',
    ]);
    expect(pledge.rows[0]?.status).toBe('INVALIDATED');
    const locked = await asUser(app, IDS.member, (client) =>
      client.query<{ lock_project_build_slot_quota: number | string | null }>(
        'SELECT lock_project_build_slot_quota($1)',
        [IDS.aster],
      ),
    );
    expect(locked.rows[0]?.lock_project_build_slot_quota).not.toBeNull();
  });

  it('DEFINER project/channel/task lookups hide Aster private columns from outsider and anon', async () => {
    for (const userId of [null, IDS.outsider]) {
      const project = await asUser(app, userId, (client) =>
        client.query<{ name: string | null; visibility: string; description_markdown: string | null }>(
          'SELECT name, visibility, description_markdown FROM lookup_project_by_id($1)',
          [IDS.aster],
        ),
      );
      expect(project.rows[0]?.visibility).toBe('PRIVATE');
      expect(project.rows[0]?.name).toBeNull();
      expect(project.rows[0]?.description_markdown).toBeNull();

      const channel = await asUser(app, userId, (client) =>
        client.query<{ name: string | null; project_id: string }>(
          'SELECT name, project_id FROM lookup_channel_by_id($1)',
          [IDS.asterChannel],
        ),
      );
      expect(channel.rows[0]?.project_id).toBe(IDS.aster);
      expect(channel.rows[0]?.name).toBeNull();

      const task = await asUser(app, userId, (client) =>
        client.query<{ title: string | null; project_id: string }>(
          'SELECT title, project_id FROM lookup_task_by_id($1)',
          [IDS.asterTask],
        ),
      );
      expect(task.rows[0]?.project_id).toBe(IDS.aster);
      expect(task.rows[0]?.title).toBeNull();
    }

    const ownerProject = await asUser(app, IDS.owner, (client) =>
      client.query<{ name: string }>('SELECT name FROM lookup_project_by_id($1)', [IDS.aster]),
    );
    expect(ownerProject.rows[0]?.name).toBe('Project Aster');
  });

  it('denies app_user entitlement writers for any GUC and keeps service-path grants working', async () => {
    const insertSql = `SELECT insert_entitlement_grant(
      'grn_hack', 'personal_plan', 'builder_plus', 'max_personal_runners',
      '99'::jsonb, 'user', $1, 0, null, 0
    )`;
    const expireSql = `SELECT expire_entitlement_grants('grn_', 'user', $1, $2)`;
    for (const userId of [null, IDS.outsider, IDS.owner]) {
      await expect(asUser(app, userId, (client) => client.query(insertSql, [IDS.outsider]))).rejects.toThrow(
        /does not exist|permission denied/i,
      );
      await expect(
        asUser(app, userId, (client) => client.query(expireSql, [IDS.owner, Date.now()])),
      ).rejects.toThrow(/does not exist|permission denied/i);
    }
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO entitlement_grants (
             id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
           ) VALUES ('grn_self', 'personal_plan', 'builder_plus', 'max_personal_runners', '99'::jsonb, 'user', $1, 0, null, 0)`,
          [IDS.outsider],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    const leaked = await asUser(app, IDS.outsider, (client) =>
      client.query<{ id: string }>('SELECT id FROM load_entitlement_grants($1, $2)', [
        'user',
        IDS.owner,
      ]),
    );
    expect(leaked.rows).toHaveLength(0);
  });

  it('denies outsider/anon runner writers after a lease is claimed without the token', async () => {
    const now = Date.now();
    await owner.query(
      `INSERT INTO runners (
         id, ownership, owner_user_id, project_id, name, status, public_key, pairing_code_hash, created_at
       ) VALUES ('rnr_matrix', 'PERSONAL', $1, $2, 'box', 'ONLINE', 'pk', null, $3)`,
      [IDS.owner, IDS.aster, now],
    );
    await owner.query(
      `INSERT INTO pledges (
         id, project_id, task_id, task_revision_hash, runner_id, contributor_id, adapter,
         capability_label, max_duration_ms, max_attempts, auto_start, workspace_write,
         network_policy, status, signature, expires_at, created_at
       ) VALUES (
         'plg_matrix', $1, $2, 'hash_a', 'rnr_matrix', $3, 'simulated', 'sim', 1000, 1, true, true,
         'none', 'LEASED', 'sig', $4, $4
       )`,
      [IDS.aster, IDS.asterTask, IDS.owner, now],
    );
    await owner.query(
      `INSERT INTO runs (
         id, project_id, task_id, pledge_id, runner_id, status, branch, pull_request_id, checkpoint, created_at
       ) VALUES ('run_aster', $1, $2, 'plg_matrix', 'rnr_matrix', 'LEASED', null, null, null, $3)`,
      [IDS.aster, IDS.asterTask, now],
    );
    await owner.query(
      `INSERT INTO manifests (id, digest, manifest) VALUES ('man_matrix', 'digest', '{}'::jsonb)`,
    );
    await owner.query(
      `INSERT INTO leases (
         id, pledge_id, run_id, runner_id, manifest_id, manifest_digest, token_hash,
         expires_at, claimed_at, revoked_at
       ) VALUES (
         'lse_matrix', 'plg_matrix', 'run_aster', 'rnr_matrix', 'man_matrix', 'digest',
         'tokenhash_secret', $1, $1, null
       )`,
      [now + 60_000],
    );

    const hiddenRun = await asUser(app, IDS.outsider, (client) =>
      client.query<{ status: string | null }>('SELECT status FROM lookup_run_by_id($1)', ['run_aster']),
    );
    expect(hiddenRun.rows[0]?.status).toBeNull();

    for (const userId of [null, IDS.outsider]) {
      await expect(
        asUser(app, userId, (client) =>
          client.query('SELECT runner_set_run_status($1, $2, $3)', ['run_aster', 'RUNNING', 'wrong']),
        ),
      ).rejects.toThrow(/runner write denied|42501/i);
      await expect(
        asUser(app, userId, (client) =>
          client.query('SELECT runner_append_run_event($1, $2, $3, $4, $5, $6)', [
            'evt_hack',
            'run_aster',
            'log',
            'nope',
            now,
            '',
          ]),
        ),
      ).rejects.toThrow(/runner write denied|42501/i);
    }

    await asUser(app, null, (client) =>
      client.query('SELECT runner_set_run_status($1, $2, $3)', [
        'run_aster',
        'RUNNING',
        'tokenhash_secret',
      ]),
    );
    const row = await owner.query<{ status: string }>('SELECT status FROM runs WHERE id = $1', [
      'run_aster',
    ]);
    expect(row.rows[0]?.status).toBe('RUNNING');
  });

  it('denies member self-promote, cross-user notifications, and anon audit inserts', async () => {
    await expect(
      asUser(app, IDS.member, (client) =>
        client.query('UPDATE project_members SET role = $3 WHERE project_id = $1 AND user_id = $2', [
          IDS.aster,
          IDS.member,
          'ADMIN',
        ]),
      ),
    ).rejects.toThrow(/role change requires owner or admin|42501|row-level security/i);
    const role = await asUser(app, IDS.member, (client) =>
      client.query<{ role: string }>(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
        [IDS.aster, IDS.member],
      ),
    );
    expect(role.rows[0]?.role).toBe('MEMBER');

    // A plain member cannot remove another member's row (RLS delete = 0 rows).
    const del = await asUser(app, IDS.member, (client) =>
      client.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [
        IDS.aster,
        IDS.owner,
      ]),
    );
    expect(del.rowCount).toBe(0);
    const ownerRow = await asUser(app, IDS.member, (client) =>
      client.query('SELECT user_id FROM project_members WHERE project_id = $1 AND user_id = $2', [
        IDS.aster,
        IDS.owner,
      ]),
    );
    expect(ownerRow.rows).toHaveLength(1);

    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO notifications (id, user_id, title, body, read, created_at)
           VALUES ('ntf_hack', $1, 'hack', 'nope', false, $2)`,
          [IDS.owner, Date.now()],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      asUser(app, null, (client) =>
        client.query(
          `INSERT INTO audit_log (id, actor_user_id, action, entity_type, entity_id, created_at)
           VALUES ('aud_hack', null, 'hack', 'project', $1, $2)`,
          [IDS.aster, Date.now()],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('revokes PUBLIC execute on SECURITY DEFINER helpers', async () => {
    const open = await owner.query<{ proname: string }>(
      `SELECT p.proname
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.prosecdef
         AND (
           p.proacl IS NULL
           OR EXISTS (
             SELECT 1
             FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
             WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
           )
         )`,
    );
    expect(open.rows).toEqual([]);
  });
});
