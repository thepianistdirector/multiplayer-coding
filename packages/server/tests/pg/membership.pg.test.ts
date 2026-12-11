import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/auth/tokens.js';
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
    const grant = await harness.owner.query<{ invite_delete: boolean }>(
      "SELECT has_table_privilege('app_user', 'invites', 'DELETE') AS invite_delete",
    );
    expect(grant.rows).toEqual([{ invite_delete: false }]);
    const accepted = await harness.app.acceptInvite('usr_esc', invite.token);
    expect(accepted.acceptedByUserId).toBe('usr_esc');
    const acceptedMember = await harness.owner.query<{ role: string }>(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [project.id, 'usr_esc'],
    );
    expect(acceptedMember.rows).toEqual([{ role: 'MEMBER' }]);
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
    for (const status of ['DRAFT', 'PAUSED', 'ARCHIVED'] as const) {
      const project = await harness.app.createSeedProject(
        'usr_own',
        projectInput(`${status.toLowerCase()}-admission`),
      );
      const invite = await harness.app.inviteToProject('usr_own', project.id, 'inv@local.test');
      await harness.owner.query('UPDATE projects SET status = $1 WHERE id = $2', [status, project.id]);

      await expect(harness.app.joinCommunity('usr_link', project.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(harness.app.acceptInvite('usr_inv', invite.token)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });

      expect(
        (
          await harness.owner.query(
            'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id <> $2',
            [project.id, 'usr_own'],
          )
        ).rows,
      ).toEqual([]);
    }
  });

});
