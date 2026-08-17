import { describe, expect, it } from 'vitest';
import { DomainError, grantFromPlan } from '@multiplayer/domain';
import { hashPassword, MultiplayerApp } from '../src/app.js';
import { seedApp } from '../src/seed.js';
import { emptyDatabase } from '../src/models.js';

describe('acceptance scenarios A–G', () => {
  it('A: public contribution through simulated runner to draft PR', async () => {
    const app = await seedApp();
    const neon = app.getPublicProject('neon-colony', null);
    expect(app.searchProjects(null).some((p) => p.slug === 'neon-colony')).toBe(true);
    app.joinCommunity('usr_alice', neon.id);
    app.requestBuilder('usr_alice', neon.id);
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub-alice',
    });
    const pledge = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
      runnerId: runner.id,
      adapter: 'simulated',
      capabilityLabel: 'codex-sim',
      maxDurationMs: 2 * 3600_000,
      maxAttempts: 2,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'signed-by-runner',
    });
    const accepted = await app.acceptPledge('usr_bob', pledge.id);
    const claimed = await app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    expect(claimed.run?.status).toBe('STARTING');
    app.markRunRunning(accepted.run.id);
    app.appendRunEvent(accepted.run.id, 'log', 'flora tick implemented');
    app.checkpointRun(accepted.run.id, 'cp-1');
    const done = await app.completeSimulatedRun(accepted.run.id);
    expect(done.pullRequest.draft).toBe(true);
    expect(done.pullRequest.state).toBe('open');
    app.reviewPullRequest('usr_reviewer', neon.id, done.pullRequest.id, true);
    const task = app.db.tasks.find((item) => item.id === 'tsk_flora');
    expect(task?.status).toBe('DONE');
    expect(app.inbox('usr_alice').length).toBeGreaterThan(0);
  });

  it('B: task bait-and-switch invalidates pledge and unused lease', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    app.joinCommunity('usr_alice', neon.id);
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub-alice',
    });
    const pledge = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
      runnerId: runner.id,
      adapter: 'simulated',
      capabilityLabel: 'codex-sim',
      maxDurationMs: 3600_000,
      maxAttempts: 1,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'sig',
    });
    const accepted = await app.acceptPledge('usr_bob', pledge.id);
    const task = app.db.tasks.find((item) => item.id === 'tsk_flora')!;
    await app.updateTask('usr_bob', task.id, {
      ...task.fields,
      acceptanceCriteria: [...task.fields.acceptanceCriteria, 'docs updated'],
    });
    expect(app.db.pledges.find((item) => item.id === pledge.id)?.status).toBe('INVALIDATED');
    expect(app.db.leases.find((item) => item.id === accepted.lease.id)?.revokedAt).not.toBeNull();
    await expect(app.claimLease(runner.id, accepted.token, accepted.manifest.digest)).rejects.toBeInstanceOf(
      DomainError,
    );
  });

  it('C: private startup is invisible and invitees join free', async () => {
    const app = await seedApp();
    expect(app.searchProjects(null).some((p) => p.slug === 'project-aster')).toBe(false);
    expect(app.searchProjects('usr_alice').some((p) => p.slug === 'project-aster')).toBe(false);
    expect(() => app.getPublicProject('project-aster', 'usr_alice')).toThrow(DomainError);
    const aster = app.db.projects.find((p) => p.slug === 'project-aster')!;
    const invite = app.inviteToProject('usr_founder', aster.id, 'member@aster.test', 'BUILDER');
    app.acceptInvite('usr_private-member', invite.token);
    expect(app.getPublicProject('project-aster', 'usr_private-member').id).toBe(aster.id);
    const org = app.db.organizations.find((item) => item.slug === 'aster-labs')!;
    app.applyPlan('usr_founder', 'project', aster.id, 'project_scale');
    const runner = app.pairRunner('usr_founder', {
      name: 'Aster project runner',
      ownership: 'PROJECT',
      projectId: aster.id,
      publicKey: 'pub-aster',
    });
    expect(runner.ownership).toBe('PROJECT');
    expect(org.billingAccountId).toBeTruthy();
  });

  it('D: free limits, social join, sponsorship, and Capacity Pass', async () => {
    const app = new MultiplayerApp(emptyDatabase());
    const seeded = await seedApp(app);
    seeded.db.users.push({
      id: 'usr_free',
      email: 'free@local.test',
      username: 'freeuser',
      displayName: 'Free User',
      passwordHash: hashPassword('password123'),
      bio: '',
      locale: 'en',
      isPlatformAdmin: false,
      createdAt: 1,
    });
    seeded.db.grants.push(
      ...grantFromPlan({
        id: 'g-free',
        source: 'personal_plan',
        planKey: 'personal_free',
        subjectType: 'user',
        subjectId: 'usr_free',
        startsAt: 0,
        expiresAt: null,
      }),
    );
    seeded.createProject('usr_free', {
      name: 'One',
      slug: 'one',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    seeded.createProject('usr_free', {
      name: 'Two',
      slug: 'two',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    seeded.createProject('usr_free', {
      name: 'Three',
      slug: 'three',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    expect(() =>
      seeded.createProject('usr_free', {
        name: 'Four',
        slug: 'four',
        tagline: 't',
        descriptionMarkdown: 'd',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      }),
    ).toThrow(/owned project/);

    const publicProjects = seeded.searchProjects(null).filter((p) => p.visibility === 'PUBLIC');
    for (const project of publicProjects.slice(0, 4)) {
      seeded.joinCommunity('usr_free', project.id);
    }
    expect(
      seeded.db.projectMembers.filter((m) => m.userId === 'usr_free' && m.role === 'MEMBER').length,
    ).toBeGreaterThan(3);

    const neon = seeded.db.projects.find((p) => p.slug === 'neon-colony')!;
    const localmind = seeded.db.projects.find((p) => p.slug === 'localmind')!;
    const range = seeded.db.projects.find((p) => p.slug === 'autonomous-cyber-range')!;
    const orbital = seeded.db.projects.find((p) => p.slug === 'orbital-maps')!;
    seeded.grantBuilder('usr_bob', neon.id, 'usr_free');
    seeded.grantBuilder('usr_bob', localmind.id, 'usr_free');
    seeded.grantBuilder('usr_bob', range.id, 'usr_free');
    expect(() => seeded.grantBuilder('usr_bob', orbital.id, 'usr_free')).toThrow(/Active Builder/);
    seeded.applyPlan('usr_bob', 'project', orbital.id, 'project_boost');
    seeded.sponsorBuilder('usr_bob', orbital.id, 'usr_free');
    expect(
      seeded.db.projectMembers.find((m) => m.userId === 'usr_free' && m.projectId === orbital.id)?.sponsored,
    ).toBe(true);

    const slotProject = seeded.db.projects.find((p) => p.slug === 'one')!;
    for (let i = 0; i < 5; i += 1) {
      seeded.activateBuildSlot('usr_free', slotProject.id, `slot-${i}`);
    }
    expect(() => seeded.activateBuildSlot('usr_free', slotProject.id, 'slot-6')).toThrow(/Build Slot/);
    seeded.applyCapacityPass('usr_free', slotProject.id);
    seeded.activateBuildSlot('usr_free', slotProject.id, 'slot-6');
  });

  it('E: provider limit preserves checkpoint', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    app.joinCommunity('usr_alice', neon.id);
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub',
    });
    const pledge = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
      runnerId: runner.id,
      adapter: 'codex',
      capabilityLabel: 'codex',
      maxDurationMs: 3600_000,
      maxAttempts: 1,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'sig',
    });
    const accepted = await app.acceptPledge('usr_bob', pledge.id);
    await app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    app.markRunRunning(accepted.run.id);
    app.checkpointRun(accepted.run.id, 'before-limit');
    const blocked = app.blockProviderLimit(accepted.run.id, 'Codex weekly limit');
    expect(blocked.status).toBe('BLOCKED_PROVIDER_LIMIT');
    expect(blocked.checkpoint).toBe('before-limit');
  });

  it('F: Build Jam create, grant, submit, judge, gallery, expiry', async () => {
    const app = await seedApp();
    const jam = app.db.jams.find((item) => item.slug === 'agentic-game-jam-2026')!;
    const pixel = app.db.projects.find((p) => p.slug === 'pixel-commons')!;
    const team = app.registerJamTeam('usr_alice', jam.id, 'Lanterns', pixel.id);
    const before = app.projectEntitlements(pixel.id).numeric.active_build_slots;
    expect(before).toBeGreaterThan(5);
    const submission = app.submitJam('usr_alice', team.id, 'Lantern District', 'https://demo.local/lanterns');
    app.scoreSubmission('usr_sponsor', submission.id, 9, 'playable + original');
    const gallery = app.jamGallery(jam.id);
    expect(gallery[0]?.averageScore).toBe(9);
    jam.endsAt = Date.now() - 1;
    const expired = app.projectEntitlements(pixel.id).numeric.active_build_slots;
    expect(expired).toBe(5);
    expect(app.db.projects.find((p) => p.id === pixel.id)).toBeTruthy();
  });

  it('G: security — private hide, forged webhook, replayed lease, revoked runner', async () => {
    const app = await seedApp();
    expect(app.searchProjects('usr_observer').some((p) => p.visibility === 'PRIVATE')).toBe(false);
    expect(app.adapters.github.verifyWebhook('sha256=dead', '{"ok":true}')).toBe(false);
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    app.joinCommunity('usr_alice', neon.id);
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub',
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
    await expect(app.claimLease(runner.id, accepted.token, accepted.manifest.digest)).rejects.toMatchObject({
      code: 'LEASE_REPLAY',
    });
    await expect(app.claimLease(runner.id, accepted.token, 'ffff')).rejects.toBeInstanceOf(DomainError);
    app.applyPlan('usr_alice', 'user', 'usr_alice', 'builder_plus');
    const runner2 = app.pairRunner('usr_alice', {
      name: 'Other',
      ownership: 'PERSONAL',
      publicKey: 'pub2',
    });
    const pledge2 = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
      runnerId: runner2.id,
      adapter: 'simulated',
      capabilityLabel: 'sim',
      maxDurationMs: 1000,
      maxAttempts: 1,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'sig',
    });
    const accepted2 = await app.acceptPledge('usr_bob', pledge2.id);
    app.revokeRunner('usr_alice', runner2.id);
    await expect(app.claimLease(runner2.id, accepted2.token, accepted2.manifest.digest)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
