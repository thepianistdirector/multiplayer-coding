import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken, randomToken } from '../../src/auth/tokens.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

describe.skipIf(!PG_ENABLED)('membership pg', () => {
  let harness: PgHarness;

  async function waitForBlockedBackend(pid: number): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const state = await harness.owner.query<{ wait_event_type: string | null }>(
        'SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1',
        [pid],
      );
      if (state.rows[0]?.wait_event_type === 'Lock') return;
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`backend ${pid} never reached an observed lock wait`);
  }

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('denies outsider INSERT into project_members even when ids are known', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outuser',
    });
    const project = await harness.app.createSeedProject(
      'usr_own',
      projectInput('gate-proj', { visibility: 'UNLISTED' }),
    );
    const client = await harness.app.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_out']);
      await expect(
        client.query(
          `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
           VALUES ($1, $2, 'MEMBER', false, $3)`,
          [project.id, 'usr_out', Date.now()],
        ),
        // Named, not the SQLSTATE. 42501 is also what a missing table grant raises, so the
        // alternation passed if app_user simply lost INSERT on project_members — a
        // different (and weaker) fact than the policy refusing a foreign membership row.
      ).rejects.toThrow(/permission denied/i);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('join_project_by_link refuses p_user_id != current_app_user()', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_joiner',
      email: 'join@local.test',
      username: 'joinuser',
    });
    const project = await harness.app.createSeedProject(
      'usr_own',
      projectInput('link-proj', { visibility: 'UNLISTED' }),
    );
    const created = await harness.app.createProjectJoinLink('usr_own', project.id);
    const stored = await harness.owner.query<{
      token_hash: string;
      created_at: string;
      expires_at: string;
    }>(
      'SELECT token_hash, created_at, expires_at FROM project_join_links WHERE id = $1',
      [created.id],
    );
    expect(created.token).toMatch(/^pjl_[0-9a-f]{64}$/);
    expect(stored.rows[0]?.token_hash).toBe(hashToken(created.token));
    expect(stored.rows[0]?.token_hash).not.toBe(created.token);
    expect(Number(stored.rows[0]?.expires_at)).toBe(created.expiresAt);
    const legacyMint = await harness.owner.query<{ signature: string | null }>(
      `SELECT to_regprocedure(
         'mint_project_join_link(text,text,text,text,bigint,bigint)'
       )::text AS signature`,
    );
    expect(legacyMint.rows[0]?.signature).toBeNull();
    const client = await harness.app.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_joiner']);
      const digestIsNotBearer = await client.query(
        'SELECT * FROM join_project_by_link($1, $2, $3, $3)',
        [hashToken(created.token), 'usr_joiner', Date.now()],
      );
      expect(digestIsNotBearer.rows).toEqual([]);
      await expect(
        client.query('SELECT * FROM join_project_by_link($1, $2, $3, $3)', [
          created.token,
          'usr_own',
          Date.now(),
        ]),
        // The function's own message, not the SQLSTATE it shares with "permission denied
        // for function": revoking EXECUTE would otherwise satisfy this pin while the
        // in-function guard it exists to observe went untested.
      ).rejects.toThrow(/join user mismatch/i);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('join-link DEFINER returns no rows for expired or revoked tokens', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_joiner',
      email: 'join@local.test',
      username: 'joinuser',
    });
    const project = await harness.app.createSeedProject(
      'usr_own',
      projectInput('exp-link', { visibility: 'UNLISTED' }),
    );
    const created = await harness.app.createProjectJoinLink('usr_own', project.id);
    await harness.app.revokeProjectJoinLink('usr_own', project.id, created.id);
    const client = await harness.app.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_joiner']);
      const revoked = await client.query('SELECT * FROM join_project_by_link($1, $2, $3, $3)', [
        created.token,
        'usr_joiner',
        Date.now(),
      ]);
      expect(revoked.rows).toEqual([]);
      const missing = await client.query('SELECT * FROM lookup_project_by_join_link($1, $2)', [
        randomToken('pjl'),
        Date.now(),
      ]);
      expect(missing.rows).toEqual([]);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('hides join links and other users’ join requests from outsiders', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_member',
      email: 'mem@local.test',
      username: 'memuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outuser',
    });
    const project = await harness.app.createSeedProject('usr_own', projectInput('vis-proj'));
    await harness.app.createProjectJoinLink('usr_own', project.id);
    const request = await harness.app.requestToJoin('usr_member', project.id, { message: 'please' });
    const client = await harness.app.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_out']);
      const links = await client.query('SELECT id FROM project_join_links');
      expect(links.rows.map((row) => row.id).sort()).toEqual([]);
      const requests = await client.query('SELECT id FROM join_requests');
      expect(requests.rows.map((row) => row.id).sort()).toEqual([]);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const ownClient = await harness.app.pool.connect();
    try {
      await ownClient.query('BEGIN');
      await ownClient.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      const mine = await ownClient.query<{ id: string }>('SELECT id FROM join_requests');
      expect(mine.rows.map((row) => row.id).sort()).toEqual([request.id].sort());
      await ownClient.query('ROLLBACK');
    } finally {
      ownClient.release();
    }
  });

  it('does not let a legacy OWNER invite address a PRIVATE joinCommunity', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_inv',
      email: 'inv@local.test',
      username: 'invuser',
    });
    const project = await harness.app.createSeedProject(
      'usr_own',
      projectInput('priv-own', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    await harness.owner.query(
      `INSERT INTO invites (id, project_id, email, role, token, created_at)
       VALUES ('inv_owner_addr', $1, 'inv@local.test', 'OWNER', $2, $3)`,
      [project.id, hashToken('invtok_owner_addr'), Date.now()],
    );
    await expect(harness.app.joinCommunity('usr_inv', project.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });
    await expect(harness.app.joinCommunity('usr_inv', 'prj_missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });
    const members = await harness.owner.query(
      `SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = 'usr_inv'`,
      [project.id],
    );
    expect(members.rowCount).toBe(0);
  });

  it('routes invite lifecycle through monotonic functions and denies direct resurrection', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_esc',
      email: 'esc@local.test',
      username: 'escuser',
    });
    const project = await harness.app.createSeedProject('usr_own', projectInput('esc-proj'));
    const invite = await harness.app.inviteToProject('usr_own', project.id, 'esc@local.test');
    const revokable = await harness.app.inviteToProject('usr_own', project.id, 'other@local.test');
    const ownerClient = await harness.app.pool.connect();
    try {
      await ownerClient.query('BEGIN');
      await ownerClient.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_own']);
      await expect(
        ownerClient.query('SELECT revoke_project_invite($1, $2, NULL)', [
          revokable.id,
          'usr_own',
        ]),
      ).resolves.toMatchObject({ rows: [{ revoke_project_invite: true }] });
      await ownerClient.query('COMMIT');
    } finally {
      ownerClient.release();
    }
    const stillLive = await harness.owner.query<{ revoked_at: string | null }>(
      'SELECT revoked_at FROM invites WHERE id = $1',
      [revokable.id],
    );
    expect(Number(stillLive.rows[0]?.revoked_at)).toBeGreaterThan(0);
    await harness.app.revokeInvite('usr_own', revokable.id);
    const firstRevokedAt = (
      await harness.owner.query<{ revoked_at: string }>('SELECT revoked_at FROM invites WHERE id = $1', [
        revokable.id,
      ])
    ).rows[0]?.revoked_at;
    await harness.app.revokeInvite('usr_own', revokable.id);
    expect(
      (
        await harness.owner.query<{ revoked_at: string }>(
          'SELECT revoked_at FROM invites WHERE id = $1',
          [revokable.id],
        )
      ).rows[0]?.revoked_at,
    ).toBe(firstRevokedAt);
    const client = await harness.app.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_esc']);
      // The invitee UPDATE policy matches this row, but the role column is not
      // grant-writable: a MEMBER invite cannot be self-escalated pre-accept.
      for (const mutation of [
        `UPDATE invites SET role = 'ADMIN' WHERE id = $1`,
        `UPDATE invites SET email = 'other@local.test' WHERE id = $1`,
        `UPDATE invites SET expires_at = ${Date.now() + 10 * 365 * 24 * 3600_000} WHERE id = $1`,
      ]) {
        // A column grant refusal says "permission denied for table invites"; keeping the
        // alternation only meant an unrelated 42501 would do.
        await expect(client.query(mutation, [invite.id])).rejects.toThrow(/permission denied/i);
        await client.query('ROLLBACK');
        await client.query('BEGIN');
        await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_esc']);
      }
      for (const [mutation, params] of [
        [
          `UPDATE invites SET accepted_at = $2, accepted_by_user_id = $3 WHERE id = $1`,
          [invite.id, Date.now(), 'usr_esc'],
        ],
        [`UPDATE invites SET revoked_at = $2 WHERE id = $1`, [invite.id, Date.now()]],
      ] as const) {
        await expect(client.query(mutation, [...params])).rejects.toThrow(
          /permission denied/i,
        );
        await client.query('ROLLBACK');
        await client.query('BEGIN');
        await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_esc']);
      }
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const row = await harness.owner.query<{ role: string }>(
      'SELECT role FROM invites WHERE id = $1',
      [invite.id],
    );
    expect(row.rows).toEqual([{ role: 'MEMBER' }]);
    const accepted = await harness.app.acceptInvite('usr_esc', invite.token);
    expect(accepted.acceptedByUserId).toBe('usr_esc');
    const acceptedMember = await harness.owner.query<{ role: string }>(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [project.id, 'usr_esc'],
    );
    expect(acceptedMember.rows).toEqual([{ role: 'MEMBER' }]);
  });

  it('keeps join-link hashes service-minted and revocation capability-scoped', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_member',
      email: 'member@local.test',
      username: 'memberuser',
    });
    const project = await harness.app.createSeedProject('usr_own', projectInput('link-grants'));
    await harness.app.joinCommunity('usr_member', project.id);
    const created = await harness.app.createProjectJoinLink('usr_own', project.id);

    const grants = await harness.owner.query<{
      ins: boolean;
      del: boolean;
      token_update: boolean;
      token_select: boolean;
      table_select: boolean;
      revoke_update: boolean;
      invite_delete: boolean;
    }>(
      `SELECT
         has_table_privilege('app_user', 'project_join_links', 'INSERT') AS ins,
         has_table_privilege('app_user', 'project_join_links', 'DELETE') AS del,
         has_column_privilege('app_user', 'project_join_links', 'token_hash', 'UPDATE') AS token_update,
         has_column_privilege('app_user', 'project_join_links', 'token_hash', 'SELECT') AS token_select,
         has_table_privilege('app_user', 'project_join_links', 'SELECT') AS table_select,
         has_column_privilege('app_user', 'project_join_links', 'revoked_at', 'UPDATE') AS revoke_update,
         has_table_privilege('app_user', 'invites', 'DELETE') AS invite_delete`,
    );
    expect(grants.rows[0]).toEqual({
      ins: false,
      del: false,
      token_update: false,
      token_select: false,
      table_select: false,
      revoke_update: false,
      invite_delete: false,
    });

    const client = await harness.app.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      await expect(
        client.query('SELECT token_hash FROM project_join_links WHERE id = $1', [created.id]),
      ).rejects.toThrow(/permission denied/i);
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      await expect(
        client.query(
          `INSERT INTO project_join_links
             (id, project_id, token_hash, created_by_user_id, created_at, expires_at)
           VALUES ('pjl_forged', $1, 'known-hash', 'usr_member', $2, $3)`,
          [project.id, Date.now(), Date.now() + 60_000],
        ),
      ).rejects.toThrow(/permission denied/i);
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      await expect(
        client.query('UPDATE project_join_links SET token_hash = $1 WHERE id = $2', [
          'rewritten-hash',
          created.id,
        ]),
      ).rejects.toThrow(/permission denied/i);
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      await expect(
        client.query('UPDATE project_join_links SET revoked_at = $1 WHERE id = $2', [
          Date.now(),
          created.id,
        ]),
      ).rejects.toThrow(/permission denied/i);
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      await expect(
        client.query('SELECT mint_project_join_link($1, $2, $3, $4, $5)', [
          'pjl_forged_fn',
          project.id,
          'usr_member',
          Date.now(),
          Date.now() + 60_000,
        ]),
      ).rejects.toThrow(/join-link mint denied/i);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    const ownerClient = await harness.app.pool.connect();
    try {
      await ownerClient.query('BEGIN');
      await ownerClient.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_own']);
      await expect(
        ownerClient.query('SELECT revoke_project_join_link($1, $2, $3, NULL)', [
          created.id,
          project.id,
          'usr_own',
        ]),
      ).resolves.toMatchObject({ rows: [{ revoke_project_join_link: true }] });
      await ownerClient.query('COMMIT');
      const live = await harness.owner.query<{ revoked_at: string | null }>(
        'SELECT revoked_at FROM project_join_links WHERE id = $1',
        [created.id],
      );
      expect(Number(live.rows[0]?.revoked_at)).toBeGreaterThan(0);

      await harness.app.revokeProjectJoinLink('usr_own', project.id, created.id);
      const firstRevokedAt = (
        await harness.owner.query<{ revoked_at: string }>(
          'SELECT revoked_at FROM project_join_links WHERE id = $1',
          [created.id],
        )
      ).rows[0]?.revoked_at;
      await harness.app.revokeProjectJoinLink('usr_own', project.id, created.id);
      expect(
        (
          await harness.owner.query<{ revoked_at: string }>(
            'SELECT revoked_at FROM project_join_links WHERE id = $1',
            [created.id],
          )
        ).rows[0]?.revoked_at,
      ).toBe(firstRevokedAt);

      await ownerClient.query('BEGIN');
      await ownerClient.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_own']);
      await expect(
        ownerClient.query('UPDATE project_join_links SET revoked_at = NULL WHERE id = $1', [created.id]),
      ).rejects.toThrow(/permission denied/i);
      await ownerClient.query('ROLLBACK');
    } finally {
      ownerClient.release();
    }
    const row = await harness.owner.query('SELECT revoked_at FROM project_join_links WHERE id = $1', [
      created.id,
    ]);
    expect(row.rows[0]?.revoked_at).not.toBeNull();
  });

  it('lets an observed committed revocation win over a join waiting on the link row', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    await insertUser(harness.owner, {
      id: 'usr_joiner',
      email: 'joiner@local.test',
      username: 'joiner',
    });
    const project = await harness.app.createSeedProject(
      'usr_own',
      projectInput('revoke-race', { visibility: 'UNLISTED' }),
    );
    const created = await harness.app.createProjectJoinLink('usr_own', project.id);
    const holder = await harness.owner.connect();
    const joiner = await harness.app.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM project_join_links WHERE id = $1 FOR UPDATE', [created.id]);
      await joiner.query('BEGIN');
      await joiner.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_joiner']);
      const pid = Number((await joiner.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid);
      const joining = joiner.query('SELECT * FROM join_project_by_link($1, $2, $3, $3)', [
        created.token,
        'usr_joiner',
        Date.now(),
      ]);
      await waitForBlockedBackend(pid);
      await holder.query('UPDATE project_join_links SET revoked_at = $1 WHERE id = $2', [
        Date.now(),
        created.id,
      ]);
      await holder.query('COMMIT');
      expect((await joining).rows).toEqual([]);
      await joiner.query('COMMIT');
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await joiner.query('ROLLBACK').catch(() => undefined);
      holder.release();
      joiner.release();
    }
    const membership = await harness.owner.query(
      'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2',
      [project.id, 'usr_joiner'],
    );
    expect(membership.rows).toHaveLength(0);
  });

  it('lets an observed committed revocation win over a join request waiting on the link row', async () => {
    await insertUser(harness.owner, { id: 'usr_own', email: 'own@local.test', username: 'ownuser' });
    await insertUser(harness.owner, {
      id: 'usr_requester',
      email: 'requester@local.test',
      username: 'requester',
    });
    const project = await harness.app.createSeedProject(
      'usr_own',
      projectInput('request-revoke-race', { visibility: 'UNLISTED' }),
    );
    const created = await harness.app.createProjectJoinLink('usr_own', project.id);
    const holder = await harness.owner.connect();
    const requester = await harness.app.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM project_join_links WHERE id = $1 FOR UPDATE', [created.id]);
      await requester.query('BEGIN');
      await requester.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_requester']);
      const pid = Number(
        (await requester.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid,
      );
      const requesting = requester.query(
        'SELECT * FROM insert_join_request_guarded($1, $2, $3, $4, $5)',
        [
          'jnr_race',
          'usr_requester',
          project.id,
          'please',
          created.token,
        ],
      );
      await waitForBlockedBackend(pid);
      await holder.query('UPDATE project_join_links SET revoked_at = $1 WHERE id = $2', [
        Date.now(),
        created.id,
      ]);
      await holder.query('COMMIT');
      expect((await requesting).rows).toEqual([]);
      await requester.query('COMMIT');
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await requester.query('ROLLBACK').catch(() => undefined);
      holder.release();
      requester.release();
    }
    const requests = await harness.owner.query('SELECT id FROM join_requests WHERE id = $1', [
      'jnr_race',
    ]);
    expect(requests.rows).toEqual([]);
  });

  it('rejects non-enum invite roles at creation and stores emails lowercased', async () => {
    await insertUser(harness.owner, {
      id: 'usr_own',
      email: 'own@local.test',
      username: 'ownuser',
    });
    const project = await harness.app.createSeedProject('usr_own', projectInput('role-proj'));
    await expect(
      harness.app.inviteToProject('usr_own', project.id, 'Casey@Local.TEST', 'WIZARD' as never),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(
      harness.app.inviteToProject('usr_own', project.id, 'bad\u0000@local.test'),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', message: 'Invalid invite email' });
    const invite = await harness.app.inviteToProject('usr_own', project.id, 'Casey@Local.TEST', 'BUILDER');
    expect(invite.email).toBe('casey@local.test');
    const rows = await harness.owner.query<{ email: string; role: string }>(
      'SELECT email, role FROM invites WHERE id = $1',
      [invite.id],
    );
    expect(rows.rows).toEqual([{ email: 'casey@local.test', role: 'BUILDER' }]);
  });

  it('rejects every admission path for DRAFT, PAUSED, and ARCHIVED projects', async () => {
    await insertUser(harness.owner, { id: 'usr_own', email: 'own@local.test', username: 'ownuser' });
    await insertUser(harness.owner, { id: 'usr_link', email: 'link@local.test', username: 'linkuser' });
    await insertUser(harness.owner, { id: 'usr_inv', email: 'inv@local.test', username: 'invuser' });
    await insertUser(harness.owner, { id: 'usr_req', email: 'req@local.test', username: 'requser' });
    const ownerSession = await harness.app.signIn('own@local.test', 'password123');
    await harness.app.reauthenticate(ownerSession.token, 'password123');
    for (const status of ['DRAFT', 'PAUSED', 'ARCHIVED'] as const) {
      const project = await harness.app.createSeedProject(
        'usr_own',
        projectInput(`${status.toLowerCase()}-admission`),
      );
      const link = await harness.app.createProjectJoinLink('usr_own', project.id);
      const invite = await harness.app.inviteToProject('usr_own', project.id, 'inv@local.test');
      const pending = await harness.app.requestToJoin('usr_req', project.id);
      await harness.owner.query('UPDATE projects SET status = $1 WHERE id = $2', [status, project.id]);

      await expect(harness.app.joinCommunity('usr_link', project.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(harness.app.joinProjectByLink('usr_link', link.token)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        harness.app.requestToJoin('usr_link', project.id, { linkToken: link.token }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(harness.app.acceptInvite('usr_inv', invite.token)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        harness.app.approveJoinRequest(ownerSession.token, pending.id),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(harness.app.createProjectJoinLink('usr_own', project.id)).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });

      expect(
        (
          await harness.owner.query(
            'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id <> $2',
            [project.id, 'usr_own'],
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await harness.owner.query(
            'SELECT status FROM join_requests WHERE id=$1',
            [pending.id],
          )
        ).rows,
      ).toEqual([{ status: 'PENDING' }]);
    }
  });

  it('serializes request insertion with approval and emits no post-approval request', async () => {
    await insertUser(harness.owner, { id: 'usr_own', email: 'own@local.test', username: 'ownuser' });
    await insertUser(harness.owner, {
      id: 'usr_requester',
      email: 'requester@local.test',
      username: 'requester',
    });
    const project = await harness.app.createSeedProject('usr_own', projectInput('request-approval-race'));
    const pending = await harness.app.requestToJoin('usr_requester', project.id);
    const initialNotifications = Number(
      (await harness.owner.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM notifications WHERE body LIKE '%requested to join%'",
      )).rows[0]?.n,
    );
    expect(initialNotifications).toBe(1);

    const holder = await harness.owner.connect();
    const decider = await harness.app.pool.connect();
    const requester = await harness.app.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `${project.id}:usr_requester`,
      ]);
      await decider.query('BEGIN');
      await decider.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_own']);
      const deciderPid = Number(
        (await decider.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid,
      );
      const deciding = decider.query('SELECT * FROM decide_join_request_guarded($1, $2, $3)', [
        pending.id,
        'APPROVED',
        'usr_own',
      ]);
      await waitForBlockedBackend(deciderPid);

      await requester.query('BEGIN');
      await requester.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_requester']);
      const requesterPid = Number(
        (await requester.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid,
      );
      const requesting = requester.query(
        'SELECT * FROM insert_join_request_guarded($1, $2, $3, $4, NULL)',
        ['jnr_after_approval', 'usr_requester', project.id, 'late'],
      );
      await waitForBlockedBackend(requesterPid);

      await holder.query('COMMIT');
      expect((await deciding).rows[0]?.status).toBe('APPROVED');
      await decider.query('COMMIT');
      expect((await requesting).rows).toEqual([]);
      await requester.query('COMMIT');
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await decider.query('ROLLBACK').catch(() => undefined);
      await requester.query('ROLLBACK').catch(() => undefined);
      holder.release();
      decider.release();
      requester.release();
    }

    const requests = await harness.owner.query<{ id: string; status: string }>(
      'SELECT id, status FROM join_requests WHERE project_id = $1',
      [project.id],
    );
    expect(requests.rows).toEqual([{ id: pending.id, status: 'APPROVED' }]);
    const notifications = await harness.owner.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM notifications WHERE body LIKE '%requested to join%'",
    );
    expect(notifications.rows[0]?.n).toBe(initialNotifications);
  });

  it('terminalizes a pending request when link or invite admission wins', async () => {
    await insertUser(harness.owner, { id: 'usr_own', email: 'own@local.test', username: 'ownuser' });
    await insertUser(harness.owner, { id: 'usr_link', email: 'link@local.test', username: 'linkuser' });
    await insertUser(harness.owner, { id: 'usr_inv', email: 'inv@local.test', username: 'invuser' });
    const linked = await harness.app.createSeedProject(
      'usr_own',
      projectInput('link-terminal', { visibility: 'UNLISTED' }),
    );
    const link = await harness.app.createProjectJoinLink('usr_own', linked.id);
    const linkRequest = await harness.app.requestToJoin('usr_link', linked.id, {
      linkToken: link.token,
    });
    await harness.app.joinProjectByLink('usr_link', link.token);

    const invited = await harness.app.createSeedProject('usr_own', projectInput('invite-terminal'));
    const inviteRequest = await harness.app.requestToJoin('usr_inv', invited.id);
    const invite = await harness.app.inviteToProject('usr_own', invited.id, 'inv@local.test');
    await harness.app.acceptInvite('usr_inv', invite.token);

    const terminal = await harness.owner.query<{
      id: string;
      status: string;
      decided_by_user_id: string;
    }>(
      `SELECT id,status,decided_by_user_id FROM join_requests
        WHERE id=ANY($1::text[]) ORDER BY id`,
      [[linkRequest.id, inviteRequest.id]],
    );
    expect(terminal.rows).toEqual(
      [
        { id: inviteRequest.id, status: 'APPROVED', decided_by_user_id: 'usr_inv' },
        { id: linkRequest.id, status: 'APPROVED', decided_by_user_id: 'usr_link' },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
    const approvalNotices = await harness.owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications
        WHERE user_id IN ('usr_link','usr_inv') AND title='Join request approved'`,
    );
    expect(approvalNotices.rows[0]?.n).toBe(0);
  });
});
