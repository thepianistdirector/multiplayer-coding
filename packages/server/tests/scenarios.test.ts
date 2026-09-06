import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import type { AppContract } from '../src/contract.js';
import { createSeededTestApp, createTestApp, ownerTestPool } from './helpers/test-app.js';

async function floraTask(app: AppContract) {
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const task = tasks.find((item) => item.title.toLowerCase().includes('flora'));
  if (!task) throw new Error('seed flora task missing');
  return task;
}

describe('acceptance scenarios A–G', () => {
  it('A: public contribution through simulated runner to draft PR', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', null);
    expect((await app.searchProjects(null)).some((p) => p.slug === 'neon-colony')).toBe(true);
    await app.joinCommunity('usr_alice', neon.id);
    await app.requestBuilder('usr_alice', neon.id);
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub-alice',
    });
    const task = await floraTask(app);
    // This simulated contribution uses an established legacy task, not a new publication draft.
    await expect(app.getScopedTask('neon-colony', task.id, 'usr_reviewer')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    if (app instanceof MultiplayerApp)
      app.db.taskPublicationEntries.find((entry) => entry.taskId === task.id)!.state =
        'LEGACY_UNREVIEWED';
    else
      await ownerTestPool()!.query(
        "UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1",
        [task.id],
      );
    const pledge = await app.offerPledge('usr_alice', {
      taskId: task.id,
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
    // Visibility and a previous claim must never supply ambient runner authority.
    await expect(app.markRunRunning(accepted.run.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.completeSimulatedRun(accepted.run.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(app.checkpointRun(accepted.run.id, 'unauthorized')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(app.appendRunEvent(accepted.run.id, 'log', 'unauthorized')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(app.blockProviderLimit(accepted.run.id, 'unauthorized')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(app.markRunRunning(accepted.run.id, 'wrong-token')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await app.markRunRunning(accepted.run.id, accepted.token);
    await app.appendRunEvent(accepted.run.id, 'log', 'flora tick implemented', accepted.token);
    await app.checkpointRun(accepted.run.id, 'cp-1', accepted.token);
    const done = await app.completeSimulatedRun(accepted.run.id, accepted.token);
    expect(done.pullRequest.draft).toBe(true);
    expect(done.pullRequest.state).toBe('open');
    await app.reviewPullRequest('usr_reviewer', neon.id, done.pullRequest.id, true);
    const finished = await app.getScopedTask('neon-colony', task.id, 'usr_bob');
    expect(finished.task.status).toBe('DONE');
    expect((await app.inbox('usr_alice')).length).toBeGreaterThan(0);
  });

  it('B: task bait-and-switch invalidates pledge and unused lease', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.joinCommunity('usr_alice', neon.id);
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub-alice',
    });
    const task = await floraTask(app);
    const scoped = await app.getScopedTask('neon-colony', task.id, 'usr_bob');
    const pledge = await app.offerPledge('usr_alice', {
      taskId: task.id,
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
    await app.updateTask('usr_bob', scoped.task.id, {
      ...scoped.task.fields,
      acceptanceCriteria: [...scoped.task.fields.acceptanceCriteria, 'docs updated'],
    });
    const view = await app.getScopedTaskView('neon-colony', task.id, 'usr_bob');
    expect(view.pledges.find((item) => item.id === pledge.id)?.status).toBe('INVALIDATED');
    const exec = await app.getRunExecution('neon-colony', accepted.run.id, 'usr_bob');
    expect(exec.lease?.revokedAt).not.toBeNull();
    await expect(
      app.claimLease(runner.id, accepted.token, accepted.manifest.digest),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('C: private startup is invisible and invitees join free', async () => {
    const app = await createSeededTestApp();
    expect((await app.searchProjects(null)).some((p) => p.slug === 'project-aster')).toBe(false);
    expect((await app.searchProjects('usr_alice')).some((p) => p.slug === 'project-aster')).toBe(
      false,
    );
    await expect(app.getPublicProject('project-aster', 'usr_alice')).rejects.toThrow(DomainError);
    const aster = await app.getProjectBySlug('project-aster', 'usr_founder');
    const invite = await app.inviteToProject(
      'usr_founder',
      aster.id,
      'member@aster.test',
      'BUILDER',
    );
    await app.acceptInvite('usr_private-member', invite.token);
    expect((await app.getPublicProject('project-aster', 'usr_private-member')).id).toBe(aster.id);
    const org = await app.getOrganization('aster-labs', 'usr_founder');
    await app.applyPlan('usr_founder', 'project', aster.id, 'project_scale');
    const runner = await app.pairRunner('usr_founder', {
      name: 'Aster project runner',
      ownership: 'PROJECT',
      projectId: aster.id,
      publicKey: 'pub-aster',
    });
    expect(runner.ownership).toBe('PROJECT');
    expect(org.billingAccountId).toBeTruthy();
  });

  it('D: public beta creation is free while other capacity limits, social join, sponsorship, and Capacity Pass remain distinct', async () => {
    const app = await createTestApp();
    const seeded = await (await import('../src/seed.js')).seedApp(app);
    await seeded.createLocalUser({
      id: 'usr_free',
      email: 'free@local.test',
      username: 'freeuser',
      displayName: 'Free User',
      password: 'password123',
      bio: '',
    });
    await seeded.createSeedProject('usr_free', {
      name: 'One',
      slug: 'one',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    await seeded.createSeedProject('usr_free', {
      name: 'Two',
      slug: 'two',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    await seeded.createSeedProject('usr_free', {
      name: 'Three',
      slug: 'three',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const fourthPublic = await seeded.createSeedProject('usr_free', {
      name: 'Four',
      slug: 'four',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    expect(fourthPublic).toMatchObject({ visibility: 'PUBLIC', betaFree: true });
    // Beta also exempts private project counts; other capacity entitlements remain separate.
    await seeded.createLocalUser({
      id: 'usr_private_limit',
      email: 'private-limit@local.test',
      username: 'privatelimit',
      displayName: 'Private limit fixture',
      password: 'password123',
      bio: '',
    });
    for (let i = 1; i <= 3; i++)
      await seeded.createSeedProject('usr_private_limit', {
        name: `Private ${i}`,
        slug: `private-limit-${i}`,
        tagline: 't',
        descriptionMarkdown: 'd',
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
      });
    await expect(
      seeded.createSeedProject('usr_private_limit', {
        name: 'Private four',
        slug: 'private-limit-four',
        tagline: 't',
        descriptionMarkdown: 'd',
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
      }),
    ).resolves.toMatchObject({ visibility: 'PRIVATE', betaFree: false });

    const publicProjects = (await seeded.searchProjects(null)).filter(
      (project) => project.visibility === 'PUBLIC' && project.ownerUserId !== 'usr_free',
    );
    for (const project of publicProjects.slice(0, 4)) {
      await seeded.joinCommunity('usr_free', project.id);
    }
    let memberCount = 0;
    for (const project of await seeded.searchProjects('usr_free')) {
      const { members } = await seeded.listProjectMembers(project.slug, 'usr_free');
      if (members.some((member) => member.userId === 'usr_free' && member.role === 'MEMBER')) {
        memberCount += 1;
      }
    }
    expect(memberCount).toBeGreaterThan(3);

    const neon = await seeded.getPublicProject('neon-colony', 'usr_bob');
    const localmind = await seeded.getPublicProject('localmind', 'usr_bob');
    const range = await seeded.getPublicProject('autonomous-cyber-range', 'usr_bob');
    const orbital = await seeded.getPublicProject('orbital-maps', 'usr_bob');
    await seeded.grantBuilder('usr_bob', neon.id, 'usr_free');
    await seeded.grantBuilder('usr_bob', localmind.id, 'usr_free');
    await seeded.grantBuilder('usr_bob', range.id, 'usr_free');
    await expect(seeded.grantBuilder('usr_bob', orbital.id, 'usr_free')).rejects.toThrow(
      /Active Builder/,
    );
    await seeded.applyPlan('usr_bob', 'project', orbital.id, 'project_boost');
    await seeded.sponsorBuilder('usr_bob', orbital.id, 'usr_free');
    const orbitalMembers = await seeded.listProjectMembers('orbital-maps', 'usr_bob');
    expect(orbitalMembers.members.find((member) => member.userId === 'usr_free')?.sponsored).toBe(
      true,
    );

    const slotProject = await seeded.getPublicProject('one', 'usr_free');
    for (let i = 0; i < 5; i += 1) {
      await seeded.activateBuildSlot('usr_free', slotProject.id, `slot-${i}`);
    }
    await expect(seeded.activateBuildSlot('usr_free', slotProject.id, 'slot-6')).rejects.toThrow(
      /Build Slot/,
    );
    await seeded.applyCapacityPass('usr_free', slotProject.id);
    await seeded.activateBuildSlot('usr_free', slotProject.id, 'slot-6');
  });

  it('E: provider limit preserves checkpoint', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.joinCommunity('usr_alice', neon.id);
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub',
    });
    const task = await floraTask(app);
    const pledge = await app.offerPledge('usr_alice', {
      taskId: task.id,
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
    await app.markRunRunning(accepted.run.id, accepted.token);
    await app.checkpointRun(accepted.run.id, 'before-limit', accepted.token);
    const blocked = await app.blockProviderLimit(
      accepted.run.id,
      'Codex weekly limit',
      accepted.token,
    );
    expect(blocked.status).toBe('BLOCKED_PROVIDER_LIMIT');
    expect(blocked.checkpoint).toBe('before-limit');
  });

  it('F: Build Jam create, grant, submit, judge, gallery, expiry', async () => {
    const app = await createSeededTestApp();
    const jam = await app.getJamBySlug('agentic-game-jam-2026');
    const pixel = await app.getPublicProject('pixel-commons', 'usr_alice');
    const team = await app.registerJamTeam('usr_alice', jam.jam.id, 'Lanterns', pixel.id);
    const before = (await app.projectEntitlements(pixel.id)).numeric.active_build_slots;
    expect(before).toBeGreaterThan(5);
    const submission = await app.submitJam(
      'usr_alice',
      team.id,
      'Lantern District',
      'https://demo.local/lanterns',
    );
    await app.scoreSubmission('usr_sponsor', submission.id, 9, 'playable + original');
    const gallery = await app.jamGallery(jam.jam.id);
    expect(gallery[0]?.averageScore).toBe(9);
    const expired = (await app.projectEntitlements(pixel.id, jam.jam.endsAt + 1)).numeric
      .active_build_slots;
    expect(expired).toBe(5);
    expect((await app.getPublicProject('pixel-commons', 'usr_alice')).id).toBe(pixel.id);
  });

  it('G: security — private hide, forged webhook, replayed lease, revoked runner', async () => {
    const app = await createSeededTestApp();
    expect((await app.searchProjects('usr_observer')).some((p) => p.visibility === 'PRIVATE')).toBe(
      false,
    );
    expect(app.adapters.github.verifyWebhook('sha256=dead', '{"ok":true}')).toBe(false);
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.joinCommunity('usr_alice', neon.id);
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'Alice laptop',
      ownership: 'PERSONAL',
      publicKey: 'pub',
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
    await expect(
      app.claimLease(runner.id, accepted.token, accepted.manifest.digest),
    ).rejects.toMatchObject({
      code: 'LEASE_REPLAY',
    });
    await expect(app.claimLease(runner.id, accepted.token, 'ffff')).rejects.toBeInstanceOf(
      DomainError,
    );
    await app.applyPlan('usr_alice', 'user', 'usr_alice', 'builder_plus');
    const runner2 = await app.pairRunner('usr_alice', {
      name: 'Other',
      ownership: 'PERSONAL',
      publicKey: 'pub2',
    });
    const pledge2 = await app.offerPledge('usr_alice', {
      taskId: task.id,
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
    await app.revokeRunner('usr_alice', runner2.id);
    await expect(
      app.claimLease(runner2.id, accepted2.token, accepted2.manifest.digest),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
