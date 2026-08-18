import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

describe.skipIf(!PG_ENABLED)('social pg', () => {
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

  it('joins a public community for free', async () => {
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    const project = await harness.app.createProject('usr_bob', projectInput('neon-colony'));
    const member = await harness.app.joinCommunity('usr_alice', project.id);
    expect(member?.role).toBe('MEMBER');
    expect(member?.sponsored).toBe(false);
    expect(member?.userId).toBe('usr_alice');
  });

  it('invites and accepts a project invite', async () => {
    await insertUser(harness.owner, {
      id: 'usr_founder',
      email: 'founder@local.test',
      username: 'founder',
    });
    await insertUser(harness.owner, {
      id: 'usr_member',
      email: 'member@aster.test',
      username: 'aster-member',
    });
    const project = await harness.app.createProject(
      'usr_founder',
      projectInput('project-aster', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    await expect(harness.app.joinCommunity('usr_member', project.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const invite = await harness.app.inviteToProject(
      'usr_founder',
      project.id,
      'member@aster.test',
      'BUILDER',
    );
    expect(invite.email).toBe('member@aster.test');
    expect(invite.role).toBe('BUILDER');

    const accepted = await harness.app.acceptInvite('usr_member', invite.token);
    expect(accepted.token).toBe(invite.token);
    const visible = await harness.app.getPublicProject('project-aster', 'usr_member');
    expect(visible.id).toBe(project.id);
  });

  it('refuses to accept a legacy OWNER-role invite row and writes no membership', async () => {
    await insertUser(harness.owner, {
      id: 'usr_legacy_owner',
      email: 'legacyowner@local.test',
      username: 'legacyowner',
    });
    await insertUser(harness.owner, {
      id: 'usr_legacy_invitee',
      email: 'legacyinvitee@local.test',
      username: 'legacyinvitee',
    });
    const project = await harness.app.createProject('usr_legacy_owner', projectInput('legacy-own'));
    // Simulate a pre-guard persisted OWNER invite; creation now rejects these,
    // so inject the row directly.
    await harness.owner.query(
      `INSERT INTO invites (id, project_id, email, role, token, created_at)
       VALUES ('inv_legacy_owner', $1, 'legacyinvitee@local.test', 'OWNER', 'invtok_legacy_owner', $2)`,
      [project.id, Date.now()],
    );
    await expect(
      harness.app.acceptInvite('usr_legacy_invitee', 'invtok_legacy_owner'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const rows = await harness.owner.query(
      `SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = 'usr_legacy_invitee'`,
      [project.id],
    );
    expect(rows.rowCount).toBe(0);
  });

  it('rejects OWNER-role invites: INVALID_STATE when authorized, FORBIDDEN when not', async () => {
    await insertUser(harness.owner, {
      id: 'usr_inv_owner',
      email: 'invowner@local.test',
      username: 'invowner',
    });
    await insertUser(harness.owner, {
      id: 'usr_outsider',
      email: 'outsider@local.test',
      username: 'outsiderx',
    });
    const project = await harness.app.createProject('usr_inv_owner', projectInput('owner-gate'));
    // Authorized caller: the OWNER role itself is invalid.
    await expect(
      harness.app.inviteToProject('usr_inv_owner', project.id, 'x@local.test', 'OWNER'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    // Unauthorized caller: capability gate fires first, no role oracle.
    await expect(
      harness.app.inviteToProject('usr_outsider', project.id, 'x@local.test', 'OWNER'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const rows = await harness.owner.query(
      `SELECT 1 FROM invites WHERE project_id = $1 AND role = 'OWNER'`,
      [project.id],
    );
    expect(rows.rowCount).toBe(0);
  });

  it('enforces unsponsored builder quota and allows sponsorship after slots exist', async () => {
    await insertUser(harness.owner, {
      id: 'usr_a',
      email: 'a@local.test',
      username: 'ownera',
    });
    await insertUser(harness.owner, {
      id: 'usr_b',
      email: 'b@local.test',
      username: 'ownerb',
    });
    await insertUser(harness.owner, {
      id: 'usr_free',
      email: 'free@local.test',
      username: 'freeuser',
    });

    const one = await harness.app.createProject('usr_a', projectInput('p1'));
    const two = await harness.app.createProject('usr_a', projectInput('p2'));
    const three = await harness.app.createProject('usr_a', projectInput('p3'));
    const four = await harness.app.createProject('usr_b', projectInput('p4'));

    await harness.app.grantBuilder('usr_a', one.id, 'usr_free');
    await harness.app.grantBuilder('usr_a', two.id, 'usr_free');
    await harness.app.grantBuilder('usr_a', three.id, 'usr_free');
    await expect(harness.app.grantBuilder('usr_b', four.id, 'usr_free')).rejects.toBeInstanceOf(
      DomainError,
    );
    await expect(harness.app.grantBuilder('usr_b', four.id, 'usr_free')).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    expect(await harness.app.externalUnsponsoredBuilderCount('usr_free')).toBe(3);

    await expect(harness.app.sponsorBuilder('usr_b', four.id, 'usr_free')).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });

    await harness.owner.query(
      `INSERT INTO entitlement_grants (
         id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
       ) VALUES (
         'grn_slots', 'project_plan', 'project_boost', 'sponsored_builder_slots', '20'::jsonb,
         'project', $1, 0, null, 50
       )`,
      [four.id],
    );
    const sponsored = await harness.app.sponsorBuilder('usr_b', four.id, 'usr_free');
    expect(sponsored.role).toBe('BUILDER');
    expect(sponsored.sponsored).toBe(true);
    expect(await harness.app.externalUnsponsoredBuilderCount('usr_free')).toBe(3);
  });

  it('follows a public project and requests builder access', async () => {
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    const project = await harness.app.createProject('usr_bob', projectInput('follow-me'));
    await harness.app.followProject('usr_alice', project.id);
    const requested = await harness.app.requestBuilder('usr_alice', project.id);
    expect(requested).toEqual({ status: 'requested' });
    const member = await harness.app.joinCommunity('usr_alice', project.id);
    expect(member?.role).toBe('MEMBER');
  });
});
