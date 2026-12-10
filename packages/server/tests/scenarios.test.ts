import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { createSeededTestApp, createTestApp } from './helpers/test-app.js';

describe('acceptance scenarios', () => {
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

  it('D: public beta creation is free while other capacity limits, social join and sponsorship remain distinct', async () => {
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

  it('G: security — private hide and forged webhook', async () => {
    const app = await createSeededTestApp();
    expect((await app.searchProjects('usr_observer')).some((p) => p.visibility === 'PRIVATE')).toBe(
      false,
    );
    expect(app.adapters.github.verifyWebhook('sha256=dead', '{"ok":true}')).toBe(false);
  });
});
