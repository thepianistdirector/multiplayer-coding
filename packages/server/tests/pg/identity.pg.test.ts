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
    expect(session.token.startsWith('sess_')).toBe(true);

    expect(await harness.app.sessionUser(null)).toBeNull();
    expect(await harness.app.sessionUser('sess_missing')).toBeNull();
    const fromToken = await harness.app.sessionUser(session.token);
    expect(fromToken?.id).toBe('usr_ada');
  });

  it('throws UNSUPPORTED from snapshot', async () => {
    await expect(harness.app.snapshot()).rejects.toBeInstanceOf(UnsupportedError);
    await expect(harness.app.snapshot()).rejects.toMatchObject({ code: 'UNSUPPORTED' });
  });

  it('creates an organization and project, then enforces PROJ-04 concurrently', async () => {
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

    await harness.app.createProject('usr_free', projectInput('one'));
    await harness.app.createProject('usr_free', projectInput('two'));

    const raced = await Promise.allSettled([
      harness.app.createProject('usr_free', projectInput('three-a')),
      harness.app.createProject('usr_free', projectInput('three-b')),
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
    await harness.app.createProject(
      'usr_founder',
      projectInput('project-aster', {
        name: 'Project Aster',
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
        organizationId: org.id,
      }),
    );
    await harness.app.createProject(
      'usr_founder',
      projectInput('quiet-unlisted', { visibility: 'UNLISTED' }),
    );
    await harness.app.createProject(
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
      code: 'PRIVATE_PROJECT',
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
    const project = await harness.app.createProject(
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
        createdAt: 1,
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
        createdAt: 1,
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
        createdAt: 1,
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
        createdAt: 1,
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
      { projectId: project.id, userId: 'usr_member', role: 'MEMBER', sponsored: false, createdAt: 1 },
    );

    for (const userId of ['usr_owner', 'usr_member', 'usr_billing'] as const) {
      const pgCaps = [...(await harness.app.capabilitiesFor(userId, project))].sort();
      const memCaps = [...(await mem.capabilitiesFor(userId, project))].sort();
      expect(pgCaps).toEqual(memCaps);
    }

    expect((await harness.app.capabilitiesFor('usr_billing', project)).has('treasury.manage')).toBe(
      true,
    );
    expect((await harness.app.capabilitiesFor('usr_billing', project)).has('plan.apply')).toBe(true);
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
