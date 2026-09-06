import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { createBillingAdapter } from '@multiplayer/billing';
import { defaultAdapters } from '../src/app.js';
import type { AppContract } from '../src/contract.js';
import { createSeededTestApp, createTestApp } from './helpers/test-app.js';

async function expectForbidden(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    throw new Error('expected FORBIDDEN');
  } catch (error) {
    if (error instanceof Error && error.message === 'expected FORBIDDEN') throw error;
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('FORBIDDEN');
  }
}

async function floraTask(app: AppContract) {
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const task = tasks.find((item) => item.title.toLowerCase().includes('flora'));
  if (!task) throw new Error('seed flora task missing');
  return task;
}

describe('authorization and org billing', () => {
  it('does not enumerate a private org or its projects to strangers', async () => {
    const app = await createSeededTestApp();
    await expect(app.getOrganization('aster-labs', null)).rejects.toThrow(DomainError);
    await expect(app.getOrganization('aster-labs', 'usr_alice')).rejects.toThrow(DomainError);
    const org = await app.getOrganization('aster-labs', 'usr_founder');
    const visibleToStranger = await app.listOrganizationProjects(org.id, null);
    expect(visibleToStranger.map((p) => p.name).join(',')).not.toMatch(/Aster/);
    const visibleToOwner = await app.listOrganizationProjects(org.id, 'usr_founder');
    expect(visibleToOwner.some((p) => p.slug === 'project-aster')).toBe(true);
  });

  it('refuses a private-project task id when opened under a public slug', async () => {
    const app = await createSeededTestApp();
    const aster = await app.getProjectBySlug('project-aster', 'usr_founder');
    const secret = await app.createTask('usr_founder', aster.id, {
      title: 'Secret launch',
      goal: 'Do not leak',
      body: 'Confidential',
      acceptanceCriteria: ['stay private'],
      repositoryId: null,
      baseSha: null,
      allowedPaths: ['src/**'],
      prohibitedPaths: [],
      requiredCommands: [],
      networkPolicy: 'none',
      secretScope: [],
      maxExecutionPermissions: ['workspace-write'],
      expectedArtifactType: 'pull_request',
    });
    await expect(app.getScopedTask('neon-colony', secret.id, null)).rejects.toThrow(DomainError);
    await expect(app.getScopedTask('project-aster', secret.id, 'usr_alice')).rejects.toThrow(DomainError);
    const allowed = await app.getScopedTask('project-aster', secret.id, 'usr_founder');
    expect(allowed.task.title).toBe('Secret launch');
  });

  it('applies organization plan grants to child project quotas', async () => {
    const app = await createSeededTestApp();
    const founder = 'usr_founder';
    const org = await app.createOrganization(founder, { name: 'Quota Org', slug: 'quota-org' });
    const project = await app.createSeedProject(founder, {
      name: 'Org Child',
      slug: 'org-child',
      tagline: 'inherits org billing',
      descriptionMarkdown: 'd',
      visibility: 'PRIVATE',
      kind: 'PRIVATE_COMMERCIAL',
      organizationId: org.id,
    });
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(5);
    await app.applyPlan(founder, 'organization', org.id, 'project_scale');
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(100);
    for (let i = 0; i < 6; i += 1) {
      await app.activateBuildSlot(founder, project.id, `slot-${i}`);
    }
    const slots = await app.listProjectBuildSlots('org-child', founder);
    expect(slots.slots.length).toBe(6);
  });

  it('scopes pull review to the authorized project and never auto-merges', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const task = await floraTask(app);
    const pledge = await app.offerPledge('usr_alice', {
      taskId: task.id,
      runnerId: runner.id,
      adapter: 'simulated',
      capabilityLabel: 'sim',
      maxDurationMs: 1000,
      maxAttempts: 1,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'sig',
    });
    const accepted = await app.acceptPledge('usr_bob', pledge.id);
    await app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    await app.markRunRunning(accepted.run.id, accepted.token);
    const done = await app.completeSimulatedRun(accepted.run.id, accepted.token);
    expect(done.pullRequest.draft).toBe(true);
    await expect(app.getScopedPull('project-aster', String(done.pullRequest.number), 'usr_founder')).rejects.toThrow(
      DomainError,
    );
    const scoped = await app.getScopedPull('neon-colony', String(done.pullRequest.number), 'usr_reviewer');
    await app.reviewPullRequest('usr_reviewer', scoped.project.id, scoped.pull.id, true);
    const reviewed = await app.getScopedPull('neon-colony', String(scoped.pull.number), 'usr_reviewer');
    expect(reviewed.pull.state).toBe('approved');
    expect(reviewed.pull.draft).toBe(true);
  });

  it('applyBillingWebhook verifies the signature and raises Capacity Pass quota', async () => {
    const adapter = createBillingAdapter({ webhookSecret: 'ls' });
    const app = await createTestApp({
      adapters: {
        ...defaultAdapters(),
        billing: adapter,
      },
    });
    await (await import('../src/seed.js')).seedApp(app);
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    const before = (await app.projectEntitlements(neon.id)).numeric.active_build_slots ?? 0;
    const body = JSON.stringify({
      meta: {
        event_name: 'order_created',
        custom_data: { plan_key: 'capacity_pass', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'ord_live', attributes: { variant_id: 'var_pass' } },
    });
    await expect(app.applyBillingWebhook('deadbeef', body)).rejects.toThrow(/forged/);
    const sig = createHmac('sha256', 'ls').update(body).digest('hex');
    await app.applyBillingWebhook(sig, body);
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(before + 10);
  });

  it('requires treasury.manage, jam.host, and plan.apply on previously open mutations', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    const jam = await app.getJamBySlug('agentic-game-jam-2026');
    const org = await app.getOrganization('aster-labs', 'usr_founder');

    await expectForbidden(() => app.creditTreasury('usr_alice', neon.id, 50, 'grant'));
    expect((await app.creditTreasury('usr_bob', neon.id, 50, 'grant')).balanceMicro).toBe(50);

    await expectForbidden(() =>
      app.createJam('usr_alice', {
        slug: 'nope',
        name: 'Nope',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }),
    );
    expect(
      (
        await app.createJam('usr_sponsor', {
          slug: 'hosted-jam',
          name: 'Hosted',
          description: 'd',
          startsAt: 1,
          endsAt: 2,
        })
      ).slug,
    ).toBe('hosted-jam');

    await expectForbidden(() => app.addJamTrack('usr_alice', jam.jam.id, 'Illegal'));
    expect((await app.addJamTrack('usr_sponsor', jam.jam.id, 'Audio')).name).toBe('Audio');

    const pixel = await app.getPublicProject('pixel-commons', 'usr_alice');
    const team = await app.registerJamTeam('usr_alice', jam.jam.id, 'Lanterns', pixel.id);
    const submission = await app.submitJam('usr_alice', team.id, 'Lantern District', 'https://demo.local/lanterns');
    await expectForbidden(() => app.scoreSubmission('usr_alice', submission.id, 1, 'nope'));
    expect((await app.scoreSubmission('usr_sponsor', submission.id, 9, 'playable')).score).toBe(9);

    await expectForbidden(() => app.applyPlan('usr_alice', 'project', neon.id, 'project_boost'));
    await expectForbidden(() => app.applyPlan('usr_alice', 'user', 'usr_bob', 'builder_plus'));
    await expectForbidden(() => app.applyPlan('usr_alice', 'organization', org.id, 'project_scale'));
    await app.applyPlan('usr_alice', 'user', 'usr_alice', 'builder_plus');
    expect((await app.userEntitlements('usr_alice')).numeric.max_personal_runners).toBe(5);
    await app.applyPlan('usr_bob', 'project', neon.id, 'project_boost');
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(20);
  });

  it('grants jam.host from an explicit flag, not the sponsor username', async () => {
    const app = await createTestApp();
    await app.createSeedUser({
      id: 'usr_named_sponsor',
      email: 'named@local.test',
      username: 'sponsoruser',
      displayName: 'Named',
      password: 'password123',
      isJamHost: false,
    });
    await app.createSeedUser({
      id: 'usr_granted',
      email: 'granted@local.test',
      username: 'randomhost',
      displayName: 'Granted',
      password: 'password123',
      isJamHost: true,
    });
    await expectForbidden(() =>
      app.createJam('usr_named_sponsor', {
        slug: 'nope',
        name: 'Nope',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }),
    );
    expect(
      (
        await app.createJam('usr_granted', {
          slug: 'ok-jam',
          name: 'Ok',
          description: 'd',
          startsAt: 1,
          endsAt: 2,
        })
      ).slug,
    ).toBe('ok-jam');
  });

  it('does not let seed usr_moderator createTask without a project or org capability', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await expectForbidden(() =>
      app.createTask('usr_moderator', neon.id, {
        title: 'Moderation task',
        goal: 'Should be denied',
        body: 'Platform admin must not mutate via requireCapPg',
        acceptanceCriteria: ['denied'],
        repositoryId: null,
        baseSha: null,
        allowedPaths: ['src/**'],
        prohibitedPaths: [],
        requiredCommands: [],
        networkPolicy: 'none',
        secretScope: [],
        maxExecutionPermissions: ['workspace-write'],
        expectedArtifactType: 'pull_request',
      }),
    );
  });

  it('returns detached Wave-2 identity and membership objects', async () => {
    const app = await createTestApp();
    const owner = await app.createLocalUser({
      email: 'detach-owner@local.test',
      username: 'detachowner',
      displayName: 'Detach Owner',
      password: 'password123',
    });
    const member = await app.createLocalUser({
      email: 'detach-member@local.test',
      username: 'detachmember',
      displayName: 'Detach Member',
      password: 'password123',
    });
    const org = await app.createOrganization(owner.id, { name: 'Detached Org', slug: 'detached-org' });
    const project = await app.createSeedProject(owner.id, {
      name: 'Detached Project',
      slug: 'detached-project',
      tagline: 'original',
      descriptionMarkdown: 'original',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
      organizationId: org.id,
    });
    const membership = await app.joinCommunity(member.id, project.id);
    if (!membership) throw new Error('membership missing');
    const requestUser = await app.createLocalUser({
      email: 'detach-request@local.test',
      username: 'detachrequest',
      displayName: 'Detach Request',
      password: 'password123',
    });
    const request = await app.requestToJoin(requestUser.id, project.id);

    org.name = 'mutated';
    project.name = 'mutated';
    membership.role = 'OWNER';
    request.status = 'APPROVED';

    expect((await app.getOrganization('detached-org', owner.id)).name).toBe('Detached Org');
    expect((await app.getPublicProject('detached-project', owner.id)).name).toBe('Detached Project');
    expect((await app.joinCommunity(member.id, project.id))?.role).toBe('MEMBER');
    expect((await app.requestToJoin(requestUser.id, project.id)).status).toBe('PENDING');
  });

  it('rejects nonexistent creators and foreign organization attachment', async () => {
    const app = await createTestApp();
    const owner = await app.createLocalUser({
      email: 'org-owner@local.test',
      username: 'orgowner',
      displayName: 'Org Owner',
      password: 'password123',
    });
    const outsider = await app.createLocalUser({
      email: 'org-outsider@local.test',
      username: 'orgoutsider',
      displayName: 'Org Outsider',
      password: 'password123',
    });
    const org = await app.createOrganization(owner.id, { name: 'Owned Org', slug: 'owned-org' });
    const input = {
      name: 'Forbidden Project',
      slug: 'forbidden-project',
      tagline: 'no',
      descriptionMarkdown: 'no',
      visibility: 'PUBLIC' as const,
      kind: 'OPEN_SOURCE' as const,
    };
    await expect(
      app.createSeedProject(outsider.id, { ...input, organizationId: org.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      app.createSeedProject(owner.id, { ...input, slug: 'missing-org-project', organizationId: 'org_missing' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      app.createSeedProject('usr_missing', { ...input, slug: 'missing-user-project' }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
