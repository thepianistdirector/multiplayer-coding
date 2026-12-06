import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { hashToken } from '../../src/auth/tokens.js';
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

  async function waitForBlockedBackends(pids: number[]): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const waiting = await harness.owner.query<{ pid: number }>(
        `SELECT pid FROM pg_stat_activity
          WHERE pid = ANY($1::int[]) AND wait_event_type = 'Lock'`,
        [pids],
      );
      if (waiting.rows.length === pids.length) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`backends ${pids.join(',')} never reached an observed lock wait`);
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
    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));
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
    const project = await harness.app.createSeedProject(
      'usr_founder',
      projectInput('project-aster', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    await expect(harness.app.joinCommunity('usr_member', project.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });
    await expect(harness.app.joinCommunity('usr_member', 'prj_missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });

    const invite = await harness.app.inviteToProject(
      'usr_founder',
      project.id,
      'member@aster.test',
      'BUILDER',
    );
    expect(invite.email).toBe('member@aster.test');
    expect(invite.role).toBe('BUILDER');
    expect(invite).not.toHaveProperty('tokenHash');
    const storedInvite = await harness.owner.query<{
      token: string;
      created_at: string;
      expires_at: string;
    }>('SELECT token, created_at, expires_at FROM invites WHERE id = $1', [invite.id]);
    expect(storedInvite.rows[0]?.token).toBe(hashToken(invite.token));
    expect(storedInvite.rows[0]?.token).not.toBe(invite.token);
    expect(Number(storedInvite.rows[0]?.created_at)).toBe(invite.createdAt);
    expect(Number(storedInvite.rows[0]?.expires_at)).toBe(invite.expiresAt);

    const inviteSelect = await harness.owner.query<{ allowed: boolean }>(
      "SELECT has_table_privilege('app_user', 'invites', 'SELECT') AS allowed",
    );
    expect(inviteSelect.rows[0]?.allowed).toBe(false);
    const removedHelpers = await harness.owner.query<{
      lookup: string | null;
      legacy_mint: string | null;
      legacy_consume: string | null;
      legacy_notification: string | null;
      link_pass6: string | null;
      decision_pass6: string | null;
      notification_pass6: string | null;
    }>(
      `SELECT
         to_regprocedure('lookup_invite_by_token(text)')::text AS lookup,
         to_regprocedure('mint_project_invite(text,text,text,text,text,text,bigint,bigint)')::text AS legacy_mint,
         to_regprocedure('consume_project_invite(text,text,bigint,bigint)')::text AS legacy_consume,
         to_regprocedure('insert_project_maintainer_notification(text,text)')::text AS legacy_notification,
         to_regprocedure('join_project_by_link_pass6(text,text,bigint,bigint)')::text AS link_pass6,
         to_regprocedure('decide_join_request_guarded_pass6(text,text,text)')::text AS decision_pass6,
         to_regprocedure('insert_user_notification_pass6(text,text,text,text,bigint)')::text AS notification_pass6`,
    );
    expect(removedHelpers.rows[0]).toEqual({
      lookup: null,
      legacy_mint: null,
      legacy_consume: null,
      legacy_notification: null,
      link_pass6: null,
      decision_pass6: null,
      notification_pass6: null,
    });
    const authorityShape = await harness.owner.query<{
      mint: string | null;
      consume: string | null;
      community_join: string | null;
      link_join: string | null;
      decide_request: string | null;
      generic_notification: string | null;
      builder_request_notification: string | null;
      builder_request_transition: string | null;
      pledge_notification: string | null;
      builder_grant_notification: string | null;
      user_mint: boolean;
      user_consume: boolean;
      user_community_join: boolean;
      user_link_join: boolean;
      user_decide_request: boolean;
      user_generic_notification: boolean;
      service_generic_notification: boolean;
      user_builder_request_transition: boolean;
      service_builder_request_transition: boolean;
      user_pledge_notification: boolean;
      service_pledge_notification: boolean;
    }>(
      `SELECT
         to_regprocedure('mint_project_invite(text,text,text,text,text,bigint,bigint)')::text AS mint,
         to_regprocedure('consume_project_invite(text,text)')::text AS consume,
         to_regprocedure('join_project_community(text,text,bigint)')::text AS community_join,
         to_regprocedure('join_project_by_link(text,text,bigint,bigint)')::text AS link_join,
         to_regprocedure('decide_join_request_guarded(text,text,text)')::text AS decide_request,
         to_regprocedure('insert_user_notification(text,text,text,text,bigint)')::text AS generic_notification,
         to_regprocedure('notify_builder_request(text)')::text AS builder_request_notification,
         to_regprocedure('request_project_builder(text,text)')::text AS builder_request_transition,
         to_regprocedure('notify_pledge_offer(text)')::text AS pledge_notification,
         to_regprocedure('notify_project_builder_grant(text,text)')::text AS builder_grant_notification,
         has_function_privilege('app_user', 'mint_project_invite(text,text,text,text,text,bigint,bigint)', 'EXECUTE') AS user_mint,
         has_function_privilege('app_user', 'consume_project_invite(text,text)', 'EXECUTE') AS user_consume,
         has_function_privilege('app_user', 'join_project_community(text,text,bigint)', 'EXECUTE') AS user_community_join,
         has_function_privilege('app_user', 'join_project_by_link(text,text,bigint,bigint)', 'EXECUTE') AS user_link_join,
         has_function_privilege('app_user', 'decide_join_request_guarded(text,text,text)', 'EXECUTE') AS user_decide_request,
         has_function_privilege('app_user', 'insert_user_notification(text,text,text,text,bigint)', 'EXECUTE') AS user_generic_notification,
         has_function_privilege('app_service', 'insert_user_notification(text,text,text,text,bigint)', 'EXECUTE') AS service_generic_notification,
         has_function_privilege('app_user', 'request_project_builder(text,text)', 'EXECUTE') AS user_builder_request_transition,
         has_function_privilege('app_service', 'request_project_builder(text,text)', 'EXECUTE') AS service_builder_request_transition,
         has_function_privilege('app_user', 'notify_pledge_offer(text)', 'EXECUTE') AS user_pledge_notification,
         has_function_privilege('app_service', 'notify_pledge_offer(text)', 'EXECUTE') AS service_pledge_notification`,
    );
    expect(authorityShape.rows[0]).toEqual({
      mint: expect.any(String),
      consume: expect.any(String),
      community_join: expect.any(String),
      link_join: expect.any(String),
      decide_request: expect.any(String),
      generic_notification: expect.any(String),
      builder_request_notification: null,
      builder_request_transition: expect.any(String),
      pledge_notification: expect.any(String),
      builder_grant_notification: null,
      user_mint: true,
      user_consume: true,
      user_community_join: true,
      user_link_join: true,
      user_decide_request: true,
      user_generic_notification: false,
      service_generic_notification: true,
      user_builder_request_transition: true,
      service_builder_request_transition: false,
      user_pledge_notification: true,
      service_pledge_notification: false,
    });
    const direct = await harness.app.pool.connect();
    try {
      await direct.query('BEGIN');
      await direct.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_member']);
      const digestIsNotBearer = await direct.query(
        'SELECT * FROM consume_project_invite($1, $2)',
        [hashToken(invite.token), 'usr_member'],
      );
      expect(digestIsNotBearer.rows).toEqual([]);
      await expect(direct.query('SELECT email, role, token FROM invites')).rejects.toThrow(
        /permission denied/i,
      );
      await direct.query('ROLLBACK');
    } finally {
      direct.release();
    }

    const accepted = await harness.app.acceptInvite('usr_member', invite.token);
    expect(accepted.token).toBe(invite.token);
    expect(accepted).not.toHaveProperty('tokenHash');
    const membership = await harness.owner.query<{ role: string; sponsored: boolean }>(
      'SELECT role, sponsored FROM project_members WHERE project_id = $1 AND user_id = $2',
      [project.id, 'usr_member'],
    );
    expect(membership.rows).toEqual([{ role: 'BUILDER', sponsored: false }]);
    const visible = await harness.app.getPublicProject('project-aster', 'usr_member');
    expect(visible.id).toBe(project.id);
  });

  it('rolls invite creation back when its derived recipient notification fails', async () => {
    await insertUser(harness.owner, {
      id: 'usr_atomic_owner',
      email: 'atomic-owner@local.test',
      username: 'atomicowner',
    });
    await insertUser(harness.owner, {
      id: 'usr_atomic_recipient',
      email: 'atomic-recipient@local.test',
      username: 'atomicrecipient',
    });
    const project = await harness.app.createSeedProject(
      'usr_atomic_owner',
      projectInput('atomic-invite', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    await harness.owner.query(`
      CREATE OR REPLACE FUNCTION public.fail_invite_notification_for_test()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.title = 'Project invitation' THEN
          RAISE EXCEPTION 'forced notification failure';
        END IF;
        RETURN NEW;
      END
      $$;
      CREATE TRIGGER fail_invite_notification_for_test_trg
      BEFORE INSERT ON notifications FOR EACH ROW
      EXECUTE FUNCTION public.fail_invite_notification_for_test()
    `);
    try {
      await expect(
        harness.app.inviteToProject(
          'usr_atomic_owner',
          project.id,
          'atomic-recipient@local.test',
        ),
      ).rejects.toThrow(/forced notification failure/i);
      const durable = await harness.owner.query(
        'SELECT id FROM invites WHERE project_id = $1',
        [project.id],
      );
      expect(durable.rows).toEqual([]);
    } finally {
      await harness.owner.query(
        'DROP TRIGGER IF EXISTS fail_invite_notification_for_test_trg ON notifications',
      );
      await harness.owner.query('DROP FUNCTION IF EXISTS public.fail_invite_notification_for_test()');
    }
  });

  it('refuses a matched legacy OWNER invite and proves the role guard is load-bearing', async () => {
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
    const project = await harness.app.createSeedProject('usr_legacy_owner', projectInput('legacy-own'));
    const rawToken = 'invtok_legacy_owner';
    // Simulate a pre-guard persisted OWNER invite; creation now rejects these,
    // so inject the row directly.
    await harness.owner.query(
      `INSERT INTO invites (id, project_id, email, role, token, created_at)
       VALUES ('inv_legacy_owner', $1, 'legacyinvitee@local.test', 'OWNER', $2, $3)`,
      [project.id, hashToken(rawToken), Date.now()],
    );
    const fixture = await harness.owner.query<{ role: string; token: string }>(
      "SELECT role,token FROM invites WHERE id='inv_legacy_owner'",
    );
    expect(fixture.rows).toEqual([{ role: 'OWNER', token: hashToken(rawToken) }]);
    await expect(
      harness.app.acceptInvite('usr_legacy_invitee', rawToken),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const rows = await harness.owner.query(
      `SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = 'usr_legacy_invitee'`,
      [project.id],
    );
    expect(rows.rowCount).toBe(0);
    await harness.owner.query("UPDATE invites SET role='MEMBER' WHERE id='inv_legacy_owner'");
    await expect(harness.app.acceptInvite('usr_legacy_invitee', rawToken)).resolves.toMatchObject({
      role: 'MEMBER',
      acceptedByUserId: 'usr_legacy_invitee',
    });
  });

  it('serializes active-role invite acceptance and meters REVIEWER like BUILDER', async () => {
    await insertUser(harness.owner, {
      id: 'usr_builder_owner',
      email: 'builder-owner@local.test',
      username: 'builderowner',
    });
    await insertUser(harness.owner, {
      id: 'usr_builder_target',
      email: 'builder-target@local.test',
      username: 'buildertarget',
    });
    await harness.owner.query(
      `INSERT INTO entitlement_grants(
         id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
       ) VALUES (
         'grn_builder_limit', 'personal_plan', 'personal_free',
         'max_external_active_builder', '1'::jsonb, 'user', 'usr_builder_target', 0, NULL, 0
       )`,
    );
    const first = await harness.app.createSeedProject(
      'usr_builder_owner',
      projectInput('builder-quota-one'),
    );
    const second = await harness.app.createSeedProject(
      'usr_builder_owner',
      projectInput('builder-quota-two'),
    );
    const invites = await Promise.all([
      harness.app.inviteToProject(
        'usr_builder_owner',
        first.id,
        'builder-target@local.test',
        'BUILDER',
      ),
      harness.app.inviteToProject(
        'usr_builder_owner',
        second.id,
        'builder-target@local.test',
        'REVIEWER',
      ),
    ]);

    let remainingRawToken = '';
    const holder = await harness.owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query("SELECT id FROM users WHERE id = 'usr_builder_target' FOR UPDATE");
      const accepting = invites.map((invite) =>
        harness.app.acceptInvite('usr_builder_target', invite.token),
      );
      let observed = false;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const waiting = await harness.owner.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM pg_stat_activity
            WHERE datname = current_database()
              AND wait_event_type = 'Lock'
              AND query LIKE '%consume_project_invite%'`,
        );
        if (Number(waiting.rows[0]?.n ?? '0') >= 2) {
          observed = true;
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      }
      expect(observed).toBe(true);
      await holder.query('COMMIT');
      const settled = await Promise.allSettled(accepting);
      expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = settled.find((result) => result.status === 'rejected');
      const rejectedIndex = settled.findIndex((result) => result.status === 'rejected');
      remainingRawToken = invites[rejectedIndex]?.token ?? '';
      expect(remainingRawToken).toBeTruthy();
      expect(rejected).toMatchObject({
        status: 'rejected',
        reason: { code: 'QUOTA_EXCEEDED' },
      });
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }

    const memberships = await harness.owner.query<{ project_id: string }>(
      `SELECT project_id FROM project_members
        WHERE user_id = 'usr_builder_target'
          AND role IN ('BUILDER', 'REVIEWER') AND sponsored = false`,
    );
    expect(memberships.rows).toHaveLength(1);
    const remaining = await harness.owner.query<{ token: string }>(
      `SELECT token FROM invites
        WHERE email = 'builder-target@local.test' AND accepted_at IS NULL AND revoked_at IS NULL`,
    );
    expect(remaining.rows).toHaveLength(1);
    expect(remaining.rows[0]?.token).toBe(hashToken(remainingRawToken));

    const direct = await harness.app.pool.connect();
    try {
      await direct.query('BEGIN');
      await direct.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_builder_target']);
      await expect(
        direct.query('SELECT * FROM consume_project_invite($1, $2)', [
          remainingRawToken,
          'usr_builder_target',
        ]),
      ).rejects.toThrow(/unsponsored active builder quota exceeded/i);
      await direct.query('ROLLBACK');
    } finally {
      direct.release();
    }
    const after = await harness.owner.query(
      `SELECT project_id FROM project_members
        WHERE user_id = 'usr_builder_target'
          AND role IN ('BUILDER', 'REVIEWER') AND sponsored = false`,
    );
    expect(after.rows).toHaveLength(1);
  }, 20000);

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
    const project = await harness.app.createSeedProject('usr_inv_owner', projectInput('owner-gate'));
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

    const one = await harness.app.createSeedProject('usr_a', projectInput('p1'));
    const two = await harness.app.createSeedProject('usr_a', projectInput('p2'));
    const three = await harness.app.createSeedProject('usr_a', projectInput('p3'));
    const four = await harness.app.createSeedProject('usr_b', projectInput('p4'));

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

  it('enforces builder capacity and sponsorship authority inside direct SQL transitions', async () => {
    for (const user of [
      ['usr_quota_owner', 'quota-owner@local.test', 'quotaowner'],
      ['usr_quota_admin', 'quota-admin@local.test', 'quotaadmin'],
      ['usr_quota_target', 'quota-target@local.test', 'quotatarget'],
      ['usr_runtime_target', 'runtime-target@local.test', 'runtimetarget'],
      ['usr_sponsored_one', 'sponsored-one@local.test', 'sponsoredone'],
      ['usr_sponsored_two', 'sponsored-two@local.test', 'sponsoredtwo'],
      ['usr_sponsored_three', 'sponsored-three@local.test', 'sponsoredthree'],
    ] as const) {
      await insertUser(harness.owner, { id: user[0], email: user[1], username: user[2] });
    }
    await harness.owner.query(
      `INSERT INTO entitlement_grants(
         id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
       ) VALUES (
         'grn_quota_owner_projects', 'personal_plan', 'builder_plus',
         'max_owned_active_projects', '10'::jsonb, 'user', 'usr_quota_owner', 0, NULL, 60
       )`,
    );
    const first = await harness.app.createSeedProject(
      'usr_quota_owner',
      projectInput('quota-direct-one'),
    );
    const second = await harness.app.createSeedProject(
      'usr_quota_owner',
      projectInput('quota-direct-two'),
    );
    const third = await harness.app.createSeedProject(
      'usr_quota_owner',
      projectInput('quota-direct-three'),
    );
    const sponsoredProject = await harness.app.createSeedProject(
      'usr_quota_owner',
      projectInput('quota-sponsored'),
    );
    const noSlotsProject = await harness.app.createSeedProject(
      'usr_quota_owner',
      projectInput('quota-no-slots'),
    );
    await harness.owner.query(
      `INSERT INTO entitlement_grants(
         id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
       ) VALUES
         ('grn_quota_one', 'personal_plan', 'personal_free',
          'max_external_active_builder', '1'::jsonb, 'user', 'usr_quota_target', 0, NULL, 0),
         ('grn_sponsored_one', 'project_plan', 'project_boost',
          'sponsored_builder_slots', '1'::jsonb, 'project', $1, 0, NULL, 50)`,
      [sponsoredProject.id],
    );
    await harness.owner.query(
      `INSERT INTO project_members(project_id, user_id, role, sponsored, created_at)
       VALUES ($1, 'usr_quota_admin', 'ADMIN', false, $2)`,
      [sponsoredProject.id, Date.now()],
    );

    const admin = await harness.app.pool.connect();
    try {
      await admin.query('BEGIN');
      await admin.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_quota_admin']);
      await expect(
        admin.query('SELECT grant_project_builder($1, $2, $3, true, $4)', [
          sponsoredProject.id,
          'usr_runtime_target',
          'usr_quota_admin',
          Date.now(),
        ]),
      ).rejects.toThrow(/sponsored builder grant denied/i);
      await admin.query('ROLLBACK');
    } finally {
      admin.release();
    }

    const runtimeGrant = harness.app.grantBuilder as unknown as (
      actorId: string,
      projectId: string,
      userId: string,
      sponsored: boolean,
    ) => ReturnType<typeof harness.app.grantBuilder>;
    const runtimeResult = await runtimeGrant.call(
      harness.app,
      'usr_quota_admin',
      sponsoredProject.id,
      'usr_runtime_target',
      true,
    );
    expect(runtimeResult.sponsored).toBe(false);

    const noSlots = await harness.app.pool.connect();
    try {
      await noSlots.query('BEGIN');
      await noSlots.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_quota_owner']);
      await expect(
        noSlots.query('SELECT grant_project_builder($1, $2, $3, true, $4)', [
          noSlotsProject.id,
          'usr_sponsored_one',
          'usr_quota_owner',
          Date.now(),
        ]),
      ).rejects.toThrow(/sponsored builder quota exceeded/i);
      await noSlots.query('ROLLBACK');
    } finally {
      noSlots.release();
    }

    const userHolder = await harness.owner.connect();
    const userGrantOne = await harness.app.pool.connect();
    const userGrantTwo = await harness.app.pool.connect();
    try {
      await userHolder.query('BEGIN');
      await userHolder.query("SELECT id FROM users WHERE id = 'usr_quota_target' FOR UPDATE");
      for (const client of [userGrantOne, userGrantTwo]) {
        await client.query('SELECT set_config($1, $2, false)', ['app.user_id', 'usr_quota_owner']);
      }
      const pids = await Promise.all(
        [userGrantOne, userGrantTwo].map(async (client) =>
          Number((await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid),
        ),
      );
      const granting = [
        userGrantOne.query('SELECT grant_project_builder($1, $2, $3, false, $4)', [
          first.id,
          'usr_quota_target',
          'usr_quota_owner',
          Date.now(),
        ]),
        userGrantTwo.query('SELECT grant_project_builder($1, $2, $3, false, $4)', [
          second.id,
          'usr_quota_target',
          'usr_quota_owner',
          Date.now(),
        ]),
      ];
      await waitForBlockedBackends(pids);
      await userHolder.query('COMMIT');
      const settled = await Promise.allSettled(granting);
      expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(settled.find((result) => result.status === 'rejected')).toMatchObject({
        status: 'rejected',
        reason: { message: 'unsponsored active builder quota exceeded' },
      });
    } finally {
      await userHolder.query('ROLLBACK').catch(() => undefined);
      await userGrantOne.query('RESET app.user_id').catch(() => undefined);
      await userGrantTwo.query('RESET app.user_id').catch(() => undefined);
      userHolder.release();
      userGrantOne.release();
      userGrantTwo.release();
    }
    const unsponsored = await harness.owner.query(
      `SELECT 1 FROM project_members
        WHERE user_id = 'usr_quota_target' AND sponsored = false
          AND role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')`,
    );
    expect(unsponsored.rows).toHaveLength(1);

    const projectHolder = await harness.owner.connect();
    const sponsorOne = await harness.app.pool.connect();
    const sponsorTwo = await harness.app.pool.connect();
    try {
      await projectHolder.query('BEGIN');
      await projectHolder.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [
        sponsoredProject.id,
      ]);
      for (const client of [sponsorOne, sponsorTwo]) {
        await client.query('SELECT set_config($1, $2, false)', ['app.user_id', 'usr_quota_owner']);
      }
      const pids = await Promise.all(
        [sponsorOne, sponsorTwo].map(async (client) =>
          Number((await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid),
        ),
      );
      const granting = [
        sponsorOne.query('SELECT grant_project_builder($1, $2, $3, true, $4)', [
          sponsoredProject.id,
          'usr_sponsored_one',
          'usr_quota_owner',
          Date.now(),
        ]),
        sponsorTwo.query('SELECT grant_project_builder($1, $2, $3, true, $4)', [
          sponsoredProject.id,
          'usr_sponsored_two',
          'usr_quota_owner',
          Date.now(),
        ]),
      ];
      await waitForBlockedBackends(pids);
      await projectHolder.query('COMMIT');
      const settled = await Promise.allSettled(granting);
      expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(settled.find((result) => result.status === 'rejected')).toMatchObject({
        status: 'rejected',
        reason: { message: 'sponsored builder quota exceeded' },
      });
    } finally {
      await projectHolder.query('ROLLBACK').catch(() => undefined);
      await sponsorOne.query('RESET app.user_id').catch(() => undefined);
      await sponsorTwo.query('RESET app.user_id').catch(() => undefined);
      projectHolder.release();
      sponsorOne.release();
      sponsorTwo.release();
    }
    const sponsored = await harness.owner.query(
      `SELECT 1 FROM project_members
        WHERE project_id = $1 AND sponsored = true
          AND role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'BUILDER', 'REVIEWER')`,
      [sponsoredProject.id],
    );
    expect(sponsored.rows).toHaveLength(1);

    await harness.owner.query(
      `INSERT INTO project_members(project_id, user_id, role, sponsored, created_at)
       VALUES
         ($1, 'usr_quota_target', 'MEMBER', false, $3),
         ($2, 'usr_sponsored_three', 'MEMBER', true, $3)`,
      [third.id, sponsoredProject.id, Date.now()],
    );
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO sessions(id, user_id, token, created_at, expires_at, reauthenticated_at)
       VALUES ('sess_quota_direct', 'usr_quota_owner', 'quota-direct-token', $1, $2, $1)`,
      [at, at + 60_000],
    );
    const roleClient = await harness.app.pool.connect();
    try {
      for (const [projectId, userId, role, message] of [
        [third.id, 'usr_quota_target', 'REVIEWER', 'unsponsored active builder quota exceeded'],
        [sponsoredProject.id, 'usr_sponsored_three', 'ADMIN', 'sponsored builder quota exceeded'],
      ] as const) {
        await roleClient.query('BEGIN');
        await roleClient.query('SELECT set_config($1, $2, true)', [
          'app.user_id',
          'usr_quota_owner',
        ]);
        await expect(
          roleClient.query(
            'SELECT set_project_member_role_guarded($1, $2, $3, $4, $5, $6, $7)',
            [
              projectId,
              userId,
              role,
              'usr_quota_owner',
              'quota-direct-token',
              at,
              600_000,
            ],
          ),
        ).rejects.toThrow(new RegExp(message, 'i'));
        await roleClient.query('ROLLBACK');
      }
    } finally {
      roleClient.release();
    }
    const ownerSession = await harness.app.signIn('quota-owner@local.test', 'password123');
    await harness.app.reauthenticate(ownerSession.token, 'password123');
    await expect(
      harness.app.setMemberRole(ownerSession.token, third.id, 'usr_quota_target', 'REVIEWER'),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    await expect(
      harness.app.setMemberRole(
        ownerSession.token,
        sponsoredProject.id,
        'usr_sponsored_three',
        'ADMIN',
      ),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  }, 30000);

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
    const project = await harness.app.createSeedProject('usr_bob', projectInput('follow-me'));
    await harness.app.followProject('usr_alice', project.id);
    const requested = await harness.app.requestBuilder('usr_alice', project.id);
    expect(requested).toEqual({ status: 'requested' });
    await harness.app.requestBuilder('usr_alice', project.id);
    const notices = await harness.owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications
        WHERE user_id='usr_bob' AND body='alice requested Builder access'`,
    );
    expect(notices.rows[0]?.n).toBe(1);
    const pending = await harness.owner.query<{ status: string; version: number }>(
      `SELECT status,version FROM builder_access_requests
        WHERE project_id=$1 AND user_id='usr_alice'`,
      [project.id],
    );
    expect(pending.rows).toEqual([{ status: 'PENDING', version: 1 }]);
    const member = await harness.app.joinCommunity('usr_alice', project.id);
    expect(member?.role).toBe('MEMBER');
    await harness.app.grantBuilder('usr_bob', project.id, 'usr_alice');
    await harness.app.grantBuilder('usr_bob', project.id, 'usr_alice');
    const approved = await harness.owner.query<{ status: string; version: number }>(
      `SELECT status,version FROM builder_access_requests
        WHERE project_id=$1 AND user_id='usr_alice'`,
      [project.id],
    );
    expect(approved.rows).toEqual([{ status: 'APPROVED', version: 2 }]);
    const grants = await harness.owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications
        WHERE user_id='usr_alice' AND title='Builder access granted'`,
    );
    expect(grants.rows[0]?.n).toBe(1);
  });
});
