import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CAPABILITIES, DomainError } from '@multiplayer/domain';
import { MultiplayerApp } from '../../src/app.js';
import { withActor } from '../../src/pg/client.js';
import { capabilitiesForPg, UnsupportedError } from '../../src/pg/authz.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

describe.skipIf(!PG_ENABLED)('identity pg', () => {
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

  it('signs in with a correct password and rejects wrong/unknown credentials', async () => {
    await insertUser(harness.owner, {
      id: 'usr_ada',
      email: 'ada@local.test',
      username: 'ada',
      password: 'correct-horse',
    });

    await expect(harness.app.signIn('ada@local.test', 'nope')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Invalid credentials',
    });
    await expect(harness.app.signIn('nobody@local.test', 'correct-horse')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Invalid credentials',
    });

    const session = await harness.app.signIn('ada@local.test', 'correct-horse');
    expect(session.user.id).toBe('usr_ada');
    expect(session.user.email).toBe('ada@local.test');
    // Wave 2 (0012): access tokens are tok_-prefixed opaque credentials,
    // matching MultiplayerApp exactly; the session row id stays sess_*.
    expect(session.token.startsWith('tok_')).toBe(true);

    expect(await harness.app.sessionUser(null)).toBeNull();
    expect(await harness.app.sessionUser('sess_missing')).toBeNull();
    const fromToken = await harness.app.sessionUser(session.token);
    expect(fromToken?.id).toBe('usr_ada');
  });

  it('does not offer a whole-store dump it cannot answer', () => {
    // This used to assert that snapshot() throws UNSUPPORTED, which pinned the interface
    // lying rather than the backend refusing. snapshot() is no longer on AppContract, so
    // the affordance is absent here instead of present and broken.
    expect('snapshot' in harness.app).toBe(false);
    expect((harness.app as unknown as Record<string, unknown>).snapshot).toBeUndefined();
  });

  it('creates an organization and enforces the AFTER_BETA non-public PROJ-04 cap concurrently', async () => {
    await insertUser(harness.owner, {
      id: 'usr_free',
      email: 'free@local.test',
      username: 'freeuser',
    });

    const org = await harness.app.createOrganization('usr_free', {
      name: 'Free Labs',
      slug: 'free-labs',
    });
    expect(org.slug).toBe('free-labs');
    expect(org.billingAccountId.startsWith('bill_')).toBe(true);

    // Only the local migration owner controls this future deployment fixture.
    await harness.owner.query(`CREATE OR REPLACE FUNCTION public.project_pricing_phase()
      RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
      AS $$ SELECT 'AFTER_BETA'::text $$`);
    try {
      await harness.app.createSeedProject(
        'usr_free',
        projectInput('one', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
      );
      await harness.app.createSeedProject(
        'usr_free',
        projectInput('two', { visibility: 'UNLISTED' }),
      );

      const raced = await Promise.allSettled([
        harness.app.createSeedProject(
          'usr_free',
          projectInput('three-a', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
        ),
        harness.app.createSeedProject(
          'usr_free',
          projectInput('three-b', { visibility: 'UNLISTED' }),
        ),
      ]);
      const fulfilled = raced.filter((result) => result.status === 'fulfilled');
      const rejected = raced.filter((result) => result.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(DomainError);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        code: 'QUOTA_EXCEEDED',
      });

      const owned = await harness.app.searchProjects('usr_free');
      expect(owned.filter((project) => project.ownerUserId === 'usr_free')).toHaveLength(3);
      await expect(
        harness.app.createSeedProject(
          'usr_free',
          projectInput('still-capped', { visibility: 'PRIVATE' }),
        ),
      ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    } finally {
      await harness.owner.query(`CREATE OR REPLACE FUNCTION public.project_pricing_phase()
        RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
        AS $$ SELECT 'BETA'::text $$`);
    }
    // Restore the current deployment policy before checking public grandfathering.
    const publicBeta = await harness.app.createSeedProject('usr_free', projectInput('public-beta'));
    expect(publicBeta.visibility).toBe('PUBLIC');
    expect(publicBeta.betaFree).toBe(true);
  });

  it('allows concurrent non-public beta creation beyond the retained paid cap', async () => {
    expect(
      (await harness.owner.query('SELECT project_pricing_phase() AS phase')).rows[0].phase,
    ).toBe('BETA');
    await insertUser(harness.owner, {
      id: 'usr_beta_race',
      email: 'beta-race@local.test',
      username: 'betarace',
    });
    for (let n = 0; n < 3; n++)
      await harness.app.createSeedProject(
        'usr_beta_race',
        projectInput(`beta-first-${n}`, { visibility: 'PRIVATE' }),
      );
    const raced = await Promise.allSettled([
      harness.app.createSeedProject(
        'usr_beta_race',
        projectInput('beta-private', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
      ),
      harness.app.createSeedProject(
        'usr_beta_race',
        projectInput('beta-unlisted', { visibility: 'UNLISTED' }),
      ),
    ]);
    expect(raced.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
    expect(raced.filter((result) => result.status === 'rejected')).toHaveLength(0);
    const owned = (await harness.app.searchProjects('usr_beta_race')).filter(
      (project) => project.ownerUserId === 'usr_beta_race',
    );
    expect(owned).toHaveLength(5);
    expect(owned.every((project) => project.betaFree === false)).toBe(true);
    expect(await harness.app.searchProjects(null)).toEqual([]);
    for (const project of owned) {
      expect(
        (
          await harness.owner.query(
            'SELECT user_id,role FROM project_members WHERE project_id=$1',
            [project.id],
          )
        ).rows,
      ).toEqual([{ user_id: 'usr_beta_race', role: 'OWNER' }]);
      expect((await harness.app.getPublicProject(project.slug, 'usr_beta_race')).id).toBe(
        project.id,
      );
    }
  });

  it('rolls back project creation when the project-free grant cannot be written', async () => {
    await insertUser(harness.owner, {
      id: 'usr_atomic',
      email: 'atomic@local.test',
      username: 'atomicuser',
    });
    await harness.owner.query('REVOKE INSERT ON entitlement_grants FROM app_service');
    try {
      await expect(
        harness.app.createSeedProject('usr_atomic', projectInput('atomic-project')),
      ).rejects.toBeInstanceOf(DomainError);
    } finally {
      await harness.owner.query('GRANT INSERT ON entitlement_grants TO app_service');
    }
    for (const table of [
      'projects',
      'project_members',
      'channels',
      'credit_accounts',
      'audit_log',
    ]) {
      const rows = await harness.owner.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${table}`,
      );
      expect(rows.rows[0]?.n, table).toBe(0);
    }
    const grants = await harness.owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM entitlement_grants WHERE subject_type = 'project'`,
    );
    expect(grants.rows[0]?.n).toBe(0);
  });

  it('hides PRIVATE/UNLISTED from search and returns NOT_FOUND for a private org', async () => {
    await insertUser(harness.owner, {
      id: 'usr_founder',
      email: 'founder@local.test',
      username: 'founder',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outsider',
    });

    const org = await harness.app.createOrganization('usr_founder', {
      name: 'Aster Labs',
      slug: 'aster-labs',
    });
    await harness.app.createSeedProject(
      'usr_founder',
      projectInput('project-aster', {
        name: 'Project Aster',
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
        organizationId: org.id,
      }),
    );
    await harness.app.createSeedProject(
      'usr_founder',
      projectInput('quiet-unlisted', { visibility: 'UNLISTED' }),
    );
    await harness.app.createSeedProject(
      'usr_founder',
      projectInput('neon-public', { name: 'Neon Public' }),
    );

    const anon = await harness.app.searchProjects(null);
    const outsider = await harness.app.searchProjects('usr_out');
    expect(anon.map((project) => project.slug)).toEqual(['neon-public']);
    expect(outsider.map((project) => project.slug)).toEqual(['neon-public']);
    expect(anon.some((project) => project.slug === 'project-aster')).toBe(false);
    expect(outsider.some((project) => project.slug === 'quiet-unlisted')).toBe(false);

    await expect(harness.app.getPublicProject('project-aster', null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(harness.app.getOrganization('aster-labs', null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(harness.app.getOrganization('aster-labs', 'usr_out')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const visibleOrg = await harness.app.getOrganization('aster-labs', 'usr_founder');
    expect(visibleOrg.slug).toBe('aster-labs');
  });

  it('matches in-memory capabilitiesFor and adds platform/jam flags in capabilitiesForPg', async () => {
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owner',
    });
    await insertUser(harness.owner, {
      id: 'usr_member',
      email: 'member@local.test',
      username: 'member',
    });
    await insertUser(harness.owner, {
      id: 'usr_billing',
      email: 'bill@local.test',
      username: 'billing',
    });
    await insertUser(harness.owner, {
      id: 'usr_admin',
      email: 'admin@local.test',
      username: 'admin',
      isPlatformAdmin: true,
    });
    await insertUser(harness.owner, {
      id: 'usr_host',
      email: 'host@local.test',
      username: 'host',
      isJamHost: true,
    });

    const org = await harness.app.createOrganization('usr_owner', {
      name: 'Cap Org',
      slug: 'cap-org',
    });
    const project = await harness.app.createSeedProject(
      'usr_owner',
      projectInput('cap-proj', { organizationId: org.id }),
    );
    await harness.app.joinCommunity('usr_member', project.id);
    await harness.owner.query(
      `INSERT INTO org_members (organization_id, user_id, role) VALUES ($1, $2, 'ORG_BILLING_ADMIN')`,
      [org.id, 'usr_billing'],
    );

    const mem = new MultiplayerApp();
    mem.db.users.push(
      {
        id: 'usr_owner',
        email: 'owner@local.test',
        username: 'owner',
        displayName: 'owner',
        passwordHash: 'x',
        bio: '',
        locale: 'en',
        isPlatformAdmin: false,
        isJamHost: false,
        createdAt: 1,
        usernameClaimedAt: 1,
        emailVerifiedAt: null,
      },
      {
        id: 'usr_member',
        email: 'member@local.test',
        username: 'member',
        displayName: 'member',
        passwordHash: 'x',
        bio: '',
        locale: 'en',
        isPlatformAdmin: false,
        isJamHost: false,
        createdAt: 1,
        usernameClaimedAt: 1,
        emailVerifiedAt: null,
      },
      {
        id: 'usr_billing',
        email: 'bill@local.test',
        username: 'billing',
        displayName: 'billing',
        passwordHash: 'x',
        bio: '',
        locale: 'en',
        isPlatformAdmin: false,
        isJamHost: false,
        createdAt: 1,
        usernameClaimedAt: 1,
        emailVerifiedAt: null,
      },
      {
        id: 'usr_admin',
        email: 'admin@local.test',
        username: 'admin',
        displayName: 'admin',
        passwordHash: 'x',
        bio: '',
        locale: 'en',
        isPlatformAdmin: true,
        isJamHost: false,
        createdAt: 1,
        usernameClaimedAt: 1,
        emailVerifiedAt: null,
      },
      {
        id: 'usr_host',
        email: 'host@local.test',
        username: 'host',
        displayName: 'host',
        passwordHash: 'x',
        bio: '',
        locale: 'en',
        isPlatformAdmin: false,
        isJamHost: true,
        createdAt: 1,
        usernameClaimedAt: 1,
        emailVerifiedAt: null,
      },
    );
    mem.db.organizations.push(org);
    mem.db.organizationMembers.push(
      { organizationId: org.id, userId: 'usr_owner', role: 'ORG_OWNER' },
      { organizationId: org.id, userId: 'usr_billing', role: 'ORG_BILLING_ADMIN' },
    );
    mem.db.projects.push(project);
    mem.db.projectMembers.push(
      { projectId: project.id, userId: 'usr_owner', role: 'OWNER', sponsored: false, createdAt: 1 },
      {
        projectId: project.id,
        userId: 'usr_member',
        role: 'MEMBER',
        sponsored: false,
        createdAt: 1,
      },
    );

    for (const userId of ['usr_owner', 'usr_member', 'usr_billing'] as const) {
      const pgCaps = [...(await harness.app.capabilitiesFor(userId, project))].sort();
      const memCaps = [...(await mem.capabilitiesFor(userId, project))].sort();
      expect(pgCaps).toEqual(memCaps);
    }

    expect((await harness.app.capabilitiesFor('usr_billing', project)).has('treasury.manage')).toBe(
      true,
    );
    expect((await harness.app.capabilitiesFor('usr_billing', project)).has('plan.apply')).toBe(
      true,
    );
    expect((await harness.app.capabilitiesFor('usr_billing', project)).has('channel.read')).toBe(
      false,
    );

    await withActor(harness.app.pool, 'usr_admin', async (tx) => {
      const caps = await capabilitiesForPg(tx, 'usr_admin', project);
      expect(caps.size).toBe(CAPABILITIES.length);
      expect(caps.has('treasury.manage')).toBe(true);
      expect(caps.has('plan.apply')).toBe(true);
      expect(caps.has('jam.host')).toBe(true);
    });
    await withActor(harness.app.pool, 'usr_host', async (tx) => {
      const caps = await capabilitiesForPg(tx, 'usr_host', project);
      expect(caps.has('jam.host')).toBe(true);
      expect(caps.has('treasury.manage')).toBe(false);
    });

    const viewer = await harness.app.viewer('usr_admin');
    expect(viewer).toEqual({ userId: 'usr_admin', isPlatformAdmin: true });
  });
});
