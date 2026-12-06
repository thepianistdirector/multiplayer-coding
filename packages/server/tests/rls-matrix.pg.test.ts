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
  asterDraft: 'tsk_aster_draft',
  publicDraft: 'tsk_public_draft',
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
  // These two rows model pre-0036 content. New inserts are deliberately DRAFT;
  // make only the legacy fixtures public-readable under the publication policy.
  await owner.query(
    `UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED'
     WHERE task_id = ANY($1::text[])`,
    [[IDS.asterTask, IDS.publicTask]],
  );
  await owner.query(
    `INSERT INTO tasks (id, project_id, title, status, revision, revision_id, revision_hash, fields, created_at)
     VALUES
       ($1, $3, 'Private draft', 'READY', 1, 'trev_ad', 'hash_ad', '{}', $5),
       ($2, $4, 'Public project draft', 'READY', 1, 'trev_pd', 'hash_pd', '{}', $5)`,
    [IDS.asterDraft, IDS.publicDraft, IDS.aster, IDS.public, now],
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

  it('keeps new DRAFT tasks hidden even from a project member while the owner manages them', async () => {
    const drafts = [IDS.asterDraft, IDS.publicDraft].sort();
    const states = await owner.query<{ task_id: string; state: string }>(
      'SELECT task_id, state FROM task_publication_entries WHERE task_id = ANY($1::text[]) ORDER BY task_id',
      [drafts],
    );
    expect(states.rows).toEqual(drafts.map((task_id) => ({ task_id, state: 'DRAFT' })));
    for (const actor of [null, IDS.outsider, IDS.member, IDS.billing]) {
      const visible = await ids(actor, 'SELECT id FROM tasks ORDER BY id');
      expect(visible).not.toContain(IDS.asterDraft);
      expect(visible).not.toContain(IDS.publicDraft);
    }
    expect(await ids(IDS.owner, 'SELECT id FROM tasks ORDER BY id')).toEqual(
      [IDS.asterTask, IDS.publicTask, ...drafts].sort(),
    );
  });

  it('denies INSERT into Aster channels for outsiders and anon', async () => {
    const insert = `INSERT INTO channels (id, project_id, name, topic, kind)
                    VALUES ('chn_hack', $1, 'hack', 'nope', 'text')`;
    await expect(
      asUser(app, null, (client) => client.query(insert, [IDS.aster])),
    ).rejects.toThrow(/permission denied|row-level security/i);
    await expect(
      asUser(app, IDS.outsider, (client) => client.query(insert, [IDS.aster])),
    ).rejects.toThrow(/permission denied|row-level security/i);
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
    ).rejects.toThrow(/permission denied/i);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO org_members (organization_id, user_id, role) VALUES ($1, $2, 'ORG_MEMBER')`,
          [IDS.org, IDS.outsider],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query('SELECT insert_user_notification($1, $2, $3, $4, $5)', [
          'ntf_helper_hack',
          IDS.owner,
          'System',
          'forged',
          Date.now(),
        ]),
      ),
    ).rejects.toThrow(/notification insert denied|permission denied/i);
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
    ).rejects.toThrow(/permission denied/i);
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query(
          `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
           VALUES ($1, $2, 'OWNER', false, $3)`,
          [IDS.aster, IDS.outsider, now],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);

    await asUser(app, IDS.outsider, (client) =>
      client.query('SELECT join_project_community($1, $2, $3)', [IDS.public, IDS.outsider, now]),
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
    await expect(
      asUser(app, IDS.outsider, (client) =>
        client.query('SELECT * FROM lookup_user_by_email($1)', ['owner@aster.test']),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    for (const column of ['email', 'is_platform_admin', 'is_jam_host', 'email_verified_at']) {
      const granted = await owner.query<{ ok: boolean }>(
        "SELECT has_column_privilege('app_user', 'users', $1, 'SELECT') AS ok",
        [column],
      );
      expect(granted.rows[0]?.ok, column).toBe(false);
      await expect(
        asUser(app, IDS.outsider, (client) => client.query(`SELECT ${column} FROM users`)),
      ).rejects.toThrow(/permission denied/i);
    }
    const crossUser = await asUser(app, IDS.outsider, (client) =>
      client.query('SELECT * FROM lookup_user_for_actor($1, false)', [IDS.owner]),
    );
    expect(crossUser.rows).toEqual([]);
    const helperAcl = await owner.query<{ owned_count: boolean; auth_email: boolean; oauth_identity: boolean }>(
      `SELECT
         has_function_privilege('app_user', 'count_owned_active_projects(text)', 'EXECUTE') AS owned_count,
         has_function_privilege('app_user', 'lookup_auth_user_by_email_ci(text)', 'EXECUTE') AS auth_email,
         has_function_privilege('app_user', 'lookup_oauth_identity(text,text)', 'EXECUTE') AS oauth_identity`,
    );
    expect(helperAcl.rows[0]).toEqual({ owned_count: false, auth_email: false, oauth_identity: false });
  });

  it('denies direct project and organization mutation and public-reader project locks', async () => {
    for (const statement of [
      `UPDATE projects SET owner_user_id = '${IDS.outsider}' WHERE id = '${IDS.public}'`,
      `DELETE FROM projects WHERE id = '${IDS.public}'`,
      `UPDATE organizations SET name = 'forged' WHERE id = '${IDS.org}'`,
      `DELETE FROM org_members WHERE organization_id = '${IDS.org}'`,
    ]) {
      await expect(asUser(app, IDS.outsider, (client) => client.query(statement))).rejects.toThrow(
        /permission denied/i,
      );
    }
    const locked = await asUser(app, IDS.outsider, (client) =>
      client.query<{ locked: boolean }>(
        'SELECT lock_project_guarded($1) AS locked',
        [IDS.public],
      ),
    );
    expect(locked.rows).toEqual([{ locked: false }]);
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

  it('DEFINER project/channel/task lookups return no private existence stubs', async () => {
    for (const userId of [null, IDS.outsider]) {
      const project = await asUser(app, userId, (client) =>
        client.query<{ name: string | null; visibility: string; description_markdown: string | null }>(
          'SELECT name, visibility, description_markdown FROM lookup_project_by_id($1)',
          [IDS.aster],
        ),
      );
      expect(project.rows).toEqual([]);

      const channel = await asUser(app, userId, (client) =>
        client.query<{ name: string | null; project_id: string }>(
          'SELECT name, project_id FROM lookup_channel_by_id($1)',
          [IDS.asterChannel],
        ),
      );
      expect(channel.rows).toEqual([]);

      const task = await asUser(app, userId, (client) =>
        client.query<{ title: string | null; project_id: string }>(
          'SELECT title, project_id FROM lookup_task_by_id($1)',
          [IDS.asterTask],
        ),
      );
      expect(task.rows).toEqual([]);
    }

    const ownerProject = await asUser(app, IDS.owner, (client) =>
      client.query<{ name: string }>('SELECT name FROM lookup_project_by_id($1)', [IDS.aster]),
    );
    expect(ownerProject.rows[0]?.name).toBe('Project Aster');
  });

  it('denies app_user entitlement writes for any GUC and keeps reads scoped', async () => {
    // Two arms are gone from this pin, and the reason is worth writing down.
    //
    // They called insert_entitlement_grant and expire_entitlement_grants and accepted
    // `/does not exist|permission denied/`. A reviewer flagged the alternation as too
    // loose; checking it, neither function has ever existed in this schema — the grant
    // writers are insert_grants_from_plan and the loader below. So the arms asserted
    // that app_user cannot call two names that are not there, which is true of every
    // string. Tightening the regex would have turned a vacuous pass into a red test and
    // taught me nothing, so they are deleted and the parts that observe real privilege
    // boundaries stay: the direct INSERT is refused by policy, and the DEFINER loader
    // returns nothing for another subject.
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
    // A reviewer suggested asserting the grant as well, the way the sessions pins do. The
    // grant is there: this is a Wave 1 table and 0002 handed app_user blanket DML on it, so
    // the policy above is the only thing standing between an actor and its own free
    // entitlement. Asserting `false` here would have been a wish. Asserting `true` records
    // where the defence actually lives, and turns red the day the grant is narrowed —
    // which is the Wave 1 cleanup this wave did not do.
    const granted = await owner.query<{ ok: boolean }>(
      "SELECT has_table_privilege('app_user', 'entitlement_grants', 'INSERT') AS ok",
    );
    expect(granted.rows[0]?.ok).toBe(true);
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
    expect(hiddenRun.rows).toEqual([]);
    const hiddenPledge = await asUser(app, IDS.outsider, (client) =>
      client.query('SELECT * FROM lookup_pledge_by_id($1)', ['plg_matrix']),
    );
    expect(hiddenPledge.rows).toEqual([]);
    const hiddenRunner = await asUser(app, IDS.outsider, (client) =>
      client.query('SELECT * FROM lookup_runner_by_id($1)', ['rnr_matrix']),
    );
    expect(hiddenRunner.rows).toEqual([]);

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
    ).rejects.toThrow(/permission denied/i);
    const role = await asUser(app, IDS.member, (client) =>
      client.query<{ role: string }>(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
        [IDS.aster, IDS.member],
      ),
    );
    expect(role.rows[0]?.role).toBe('MEMBER');

    // A plain member cannot remove another member's row (RLS delete = 0 rows).
    await expect(
      asUser(app, IDS.member, (client) =>
        client.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [
          IDS.aster,
          IDS.owner,
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);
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
    ).rejects.toThrow(/permission denied|row-level security/i);

    await expect(
      asUser(app, null, (client) =>
        client.query(
          `INSERT INTO audit_log (id, actor_user_id, action, entity_type, entity_id, created_at)
           VALUES ('aud_hack', null, 'hack', 'project', $1, $2)`,
          [IDS.aster, Date.now()],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
  });

  it('limits PUBLIC DEFINER execute to the two current-access thread policy predicates', async () => {
    const open = await owner.query<{ signature: string; result_type: string }>(
      `SELECT p.oid::regprocedure::text AS signature, p.prorettype::regtype::text AS result_type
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
         )
       ORDER BY signature`,
    );
    // PUBLIC reader policies must evaluate these predicates for non-app_user roles.
    // Require their exact signatures and Boolean results; every other DEFINER,
    // including all mutation helpers and any overload, must remain closed.
    expect(open.rows).toEqual([
      { signature: 'live_thread_root(text,text,text)', result_type: 'boolean' },
      { signature: 'readable_mention_notification(text)', result_type: 'boolean' },
      { signature: 'readable_reply_notification(text)', result_type: 'boolean' },
    ]);
  });

  it('pins every public DEFINER to trusted schemas and denies schema creation', async () => {
    const unsafe = await owner.query<{ signature: string; config: string[] | null }>(
      `SELECT p.oid::regprocedure::text AS signature, p.proconfig AS config
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.prosecdef
         AND NOT COALESCE(
           p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']::text[],
           false
         )`,
    );
    expect(unsafe.rows).toEqual([]);
    const schema = await owner.query<{ public_create: boolean; user_create: boolean; service_create: boolean }>(
      `SELECT
         has_schema_privilege('public', 'public', 'CREATE') AS public_create,
         has_schema_privilege('app_user', 'public', 'CREATE') AS user_create,
         has_schema_privilege('app_service', 'public', 'CREATE') AS service_create`,
    );
    expect(schema.rows[0]).toEqual({ public_create: false, user_create: false, service_create: false });
  });

  it('denies app roles default access to future tables and functions', async () => {
    await owner.query('BEGIN');
    try {
      await owner.query('CREATE TABLE public.future_acl_probe(id integer)');
      await owner.query(`
        CREATE FUNCTION public.future_acl_probe_fn() RETURNS integer
        LANGUAGE sql AS $$ SELECT 1 $$
      `);
      const privileges = await owner.query<{
        user_table: boolean;
        service_table: boolean;
        public_function: boolean;
        user_function: boolean;
        service_function: boolean;
      }>(`SELECT
        has_table_privilege('app_user', 'public.future_acl_probe', 'SELECT') AS user_table,
        has_table_privilege('app_service', 'public.future_acl_probe', 'SELECT') AS service_table,
        EXISTS(
          SELECT 1 FROM pg_proc p,
            LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
          WHERE p.oid = 'public.future_acl_probe_fn()'::regprocedure
            AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
        ) AS public_function,
        has_function_privilege('app_user', 'public.future_acl_probe_fn()', 'EXECUTE') AS user_function,
        has_function_privilege('app_service', 'public.future_acl_probe_fn()', 'EXECUTE') AS service_function`);
      expect(privileges.rows[0]).toEqual({
        user_table: false,
        service_table: false,
        public_function: false,
        user_function: false,
        service_function: false,
      });
    } finally {
      await owner.query('ROLLBACK');
    }
  });

  it('ignores hostile pg_temp shadows in DEFINER authorization and mutation paths', async () => {
    await expect(
      asUser(app, IDS.outsider, async (client) => {
        await client.query(
          `CREATE TEMP TABLE projects (
             id text, owner_user_id text, organization_id text, archived_at bigint,
             status text, visibility text
           )`,
        );
        await client.query(
          `CREATE TEMP TABLE project_members (
             project_id text, user_id text, role text, sponsored boolean, created_at bigint
           )`,
        );
        await client.query(
          `INSERT INTO projects VALUES ($1, $2, null, null, 'ACTIVE', 'PUBLIC')`,
          [IDS.aster, IDS.outsider],
        );
        await client.query(
          `INSERT INTO project_members VALUES ($1, $2, 'OWNER', false, $3)`,
          [IDS.aster, IDS.outsider, Date.now()],
        );
        await client.query(
          `CREATE FUNCTION pg_temp.current_app_user() RETURNS text
           LANGUAGE sql IMMUTABLE AS 'SELECT ''${IDS.owner}''::text'`,
        );
        expect(
          (await client.query<{ allowed: boolean }>(
            'SELECT can_manage_project_members($1, $2) AS allowed',
            [IDS.aster, IDS.outsider],
          )).rows[0]?.allowed,
        ).toBe(false);
        await client.query('SELECT join_project_community($1, $2, $3)', [
          IDS.aster,
          IDS.outsider,
          Date.now(),
        ]);
      }),
    ).rejects.toThrow(/membership join denied/i);
    const real = await owner.query(
      'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2',
      [IDS.aster, IDS.outsider],
    );
    expect(real.rows).toEqual([]);
  });

  it('writes causal audit rows while denying every direct app_user forgery', async () => {
    const before = Date.now();
    const organizationId = 'org_causal_audit';
    await asUser(app, IDS.member, (client) =>
      client.query('SELECT * FROM create_organization_guarded($1,$2,$3,$4,$5,$6,$7)', [
        organizationId,
        'causal-audit-organization',
        'Causal audit organization',
        'bill_causal_audit',
        'cred_causal_audit',
        'aud_causal_audit',
        IDS.member,
      ]),
    );
    const normal = await owner.query<{ actor_user_id: string; created_at: string }>(
      `SELECT actor_user_id, created_at FROM audit_log
        WHERE action = 'organization.create' AND entity_id = $1`,
      [organizationId],
    );
    expect(normal.rows[0]?.actor_user_id).toBe(IDS.member);
    expect(Number(normal.rows[0]?.created_at)).toBeGreaterThanOrEqual(before - 1000);
    expect(Number(normal.rows[0]?.created_at)).toBeLessThanOrEqual(Date.now() + 1000);

    await expect(
      asUser(app, IDS.member, (client) =>
        client.query('SELECT append_audit_log($1, $2, $3, $4, $5)', [
          'aud_victim',
          IDS.owner,
          'project.create',
          'project',
          IDS.public,
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      asUser(app, IDS.member, (client) =>
        client.query(
          `INSERT INTO audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
           VALUES ('aud_time', $1, 'project.create', 'project', $2, 1)`,
          [IDS.owner, IDS.public],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });
});
