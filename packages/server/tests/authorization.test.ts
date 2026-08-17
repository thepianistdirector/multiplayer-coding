import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { createBillingAdapter } from '@multiplayer/billing';
import { MultiplayerApp } from '../src/app.js';
import { seedApp } from '../src/seed.js';
import { emptyDatabase } from '../src/models.js';

function expectForbidden(run: () => unknown): void {
  try {
    run();
    throw new Error('expected FORBIDDEN');
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('FORBIDDEN');
  }
}

describe('authorization and org billing', () => {
  it('does not enumerate a private org or its projects to strangers', async () => {
    const app = await seedApp();
    expect(() => app.getOrganization('aster-labs', null)).toThrow(DomainError);
    expect(() => app.getOrganization('aster-labs', 'usr_alice')).toThrow(DomainError);
    const org = app.getOrganization('aster-labs', 'usr_founder');
    const visibleToStranger = app.listOrganizationProjects(org.id, null);
    expect(visibleToStranger.map((p) => p.name).join(',')).not.toMatch(/Aster/);
    const visibleToOwner = app.listOrganizationProjects(org.id, 'usr_founder');
    expect(visibleToOwner.some((p) => p.slug === 'project-aster')).toBe(true);
  });

  it('refuses a private-project task id when opened under a public slug', async () => {
    const app = await seedApp();
    const aster = app.db.projects.find((p) => p.slug === 'project-aster')!;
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
    expect(() => app.getScopedTask('neon-colony', secret.id, null)).toThrow(DomainError);
    expect(() => app.getScopedTask('project-aster', secret.id, 'usr_alice')).toThrow(DomainError);
    const allowed = app.getScopedTask('project-aster', secret.id, 'usr_founder');
    expect(allowed.task.title).toBe('Secret launch');
  });

  it('applies organization plan grants to child project quotas', async () => {
    const app = new MultiplayerApp(emptyDatabase());
    await seedApp(app);
    const founder = 'usr_founder';
    const org = app.createOrganization(founder, { name: 'Quota Org', slug: 'quota-org' });
    const project = app.createProject(founder, {
      name: 'Org Child',
      slug: 'org-child',
      tagline: 'inherits org billing',
      descriptionMarkdown: 'd',
      visibility: 'PRIVATE',
      kind: 'PRIVATE_COMMERCIAL',
      organizationId: org.id,
    });
    expect(app.projectEntitlements(project.id).numeric.active_build_slots).toBe(5);
    app.applyPlan(founder, 'organization', org.id, 'project_scale');
    expect(app.projectEntitlements(project.id).numeric.active_build_slots).toBe(100);
    for (let i = 0; i < 6; i += 1) {
      app.activateBuildSlot(founder, project.id, `slot-${i}`);
    }
    expect(app.db.buildSlots.filter((s) => s.projectId === project.id).length).toBe(6);
  });

  it('scopes pull review to the authorized project and never auto-merges', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const pledge = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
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
    app.markRunRunning(accepted.run.id);
    const done = await app.completeSimulatedRun(accepted.run.id);
    expect(done.pullRequest.draft).toBe(true);
    expect(() => app.getScopedPull('project-aster', String(done.pullRequest.number), 'usr_founder')).toThrow(
      DomainError,
    );
    const scoped = app.getScopedPull('neon-colony', String(done.pullRequest.number), 'usr_reviewer');
    app.reviewPullRequest('usr_reviewer', scoped.project.id, scoped.pull.id, true);
    expect(app.db.pullRequests.find((item) => item.id === scoped.pull.id)?.state).toBe('approved');
    expect(app.db.pullRequests.find((item) => item.id === scoped.pull.id)?.draft).toBe(true);
  });

  it('applyBillingWebhook verifies the signature and raises Capacity Pass quota', async () => {
    const adapter = createBillingAdapter({ webhookSecret: 'ls' });
    const app = new MultiplayerApp(emptyDatabase(), {
      github: (await import('@multiplayer/github')).createGitHubAdapter(),
      billing: adapter,
      storage: (await import('@multiplayer/storage')).createMemoryObjectStore(),
      realtime: (await import('@multiplayer/realtime')).createInProcessRealtime(),
      imageGen: (await import('@multiplayer/image-gen')).createImageGenAdapter({
        IMAGE_GENERATION_ENABLED: 'false',
      }),
    });
    await seedApp(app);
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    const before = app.projectEntitlements(neon.id).numeric.active_build_slots ?? 0;
    const body = JSON.stringify({
      meta: {
        event_name: 'order_created',
        custom_data: { plan_key: 'capacity_pass', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'ord_live', attributes: { variant_id: 'var_pass' } },
    });
    expect(() => app.applyBillingWebhook('deadbeef', body)).toThrow(/forged/);
    const sig = createHmac('sha256', 'ls').update(body).digest('hex');
    app.applyBillingWebhook(sig, body);
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(before + 10);
  });

  it('requires treasury.manage, jam.host, and plan.apply on previously open mutations', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    const jam = app.db.jams.find((item) => item.slug === 'agentic-game-jam-2026')!;
    const org = app.db.organizations.find((item) => item.slug === 'aster-labs')!;

    expectForbidden(() => app.creditTreasury('usr_alice', neon.id, 50, 'grant'));
    expect(app.creditTreasury('usr_bob', neon.id, 50, 'grant').balanceMicro).toBe(50);

    expectForbidden(() =>
      app.createJam('usr_alice', {
        slug: 'nope',
        name: 'Nope',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }),
    );
    expect(
      app.createJam('usr_sponsor', {
        slug: 'hosted-jam',
        name: 'Hosted',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }).slug,
    ).toBe('hosted-jam');

    expectForbidden(() => app.addJamTrack('usr_alice', jam.id, 'Illegal'));
    expect(app.addJamTrack('usr_sponsor', jam.id, 'Audio').name).toBe('Audio');

    const pixel = app.db.projects.find((project) => project.slug === 'pixel-commons')!;
    const team = app.registerJamTeam('usr_alice', jam.id, 'Lanterns', pixel.id);
    const submission = app.submitJam('usr_alice', team.id, 'Lantern District', 'https://demo.local/lanterns');
    expectForbidden(() => app.scoreSubmission('usr_alice', submission.id, 1, 'nope'));
    expect(app.scoreSubmission('usr_sponsor', submission.id, 9, 'playable').score).toBe(9);

    expectForbidden(() => app.applyPlan('usr_alice', 'project', neon.id, 'project_boost'));
    expectForbidden(() => app.applyPlan('usr_alice', 'user', 'usr_bob', 'builder_plus'));
    expectForbidden(() => app.applyPlan('usr_alice', 'organization', org.id, 'project_scale'));
    app.applyPlan('usr_alice', 'user', 'usr_alice', 'builder_plus');
    expect(app.userEntitlements('usr_alice').numeric.max_personal_runners).toBe(5);
    app.applyPlan('usr_bob', 'project', neon.id, 'project_boost');
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(20);
  });

  it('grants jam.host from an explicit flag, not the sponsor username', () => {
    const app = new MultiplayerApp();
    app.db.users.push({
      id: 'usr_named_sponsor',
      email: 'named@local.test',
      username: 'sponsor',
      displayName: 'Named',
      passwordHash: 'scrypt:00:00',
      bio: '',
      locale: 'en',
      isPlatformAdmin: false,
      isJamHost: false,
      createdAt: 1,
    });
    app.db.users.push({
      id: 'usr_granted',
      email: 'granted@local.test',
      username: 'randomhost',
      displayName: 'Granted',
      passwordHash: 'scrypt:00:00',
      bio: '',
      locale: 'en',
      isPlatformAdmin: false,
      isJamHost: true,
      createdAt: 1,
    });
    expectForbidden(() =>
      app.createJam('usr_named_sponsor', {
        slug: 'nope',
        name: 'Nope',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }),
    );
    expect(
      app.createJam('usr_granted', {
        slug: 'ok-jam',
        name: 'Ok',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }).slug,
    ).toBe('ok-jam');
  });
});

