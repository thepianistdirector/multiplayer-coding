import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import type { Project } from '../src/models.js';
import type { ProjectRoadmap } from '../src/project-roadmap.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const roadmap: ProjectRoadmap = {
  vision: 'Every family can repair its own tools.',
  horizons: [{ label: '5 years', summary: 'A repair commons in every town.', goals: ['1,000 towns', 'Open parts catalog'] }],
  quarters: [
    { label: 'Q1 · Dec 2026 – Feb 2027', status: 'now', theme: 'First repair kit', summary: '', goals: ['Ship the kit'] },
    { label: 'Q2 · Mar – May 2027', status: 'next', theme: 'Parts catalog', summary: 'Find any part.', goals: [] },
  ],
};

describe('project roadmap', () => {
  let app: TestApp, project: Project;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'other'])
      await app.createSeedUser({ id, email: `${id}@roadmap.invalid`, username: `roadmap_${id}`, displayName: id, password: 'local-password' });
    project = await app.createSeedProject('owner', {
      slug: 'roadmap', name: 'Roadmap', tagline: 'Synthetic', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    });
    await app.joinCommunity('member', project.id);
  });
  afterAll(async () => {
    await ownerTestPool()?.end();
  });

  it('starts empty, saves for a maintainer and reads back for anyone who can view the project', async () => {
    expect(await app.getProjectRoadmap(project.slug, null)).toEqual({ roadmap: null, updatedAt: null });
    const saved = await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap });
    expect(saved.roadmap).toEqual(roadmap);
    expect(saved.updatedAt).toBeGreaterThan(0);
    for (const viewer of [null, 'member', 'other']) expect(await app.getProjectRoadmap(project.slug, viewer)).toEqual(saved);
  });

  it('rejects a stale or missing concurrency token and keeps the saved roadmap', async () => {
    const first = await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap });
    await expect(app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap: { ...roadmap, vision: 'Other' } }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: first.updatedAt! + 1, roadmap }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    const second = await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: first.updatedAt, roadmap: { ...roadmap, vision: 'Second' } });
    expect(second.updatedAt).toBeGreaterThan(first.updatedAt!);
    expect((await app.getProjectRoadmap(project.slug, null)).roadmap?.vision).toBe('Second');
    expect(await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: second.updatedAt, roadmap: null })).toEqual({ roadmap: null, updatedAt: null });
    expect(await app.getProjectRoadmap(project.slug, null)).toEqual({ roadmap: null, updatedAt: null });
  });

  it('requires project.configure and hides a private project roadmap from outsiders', async () => {
    for (const actor of ['member', 'other'])
      await expect(app.updateProjectRoadmap(actor, project.slug, { expectedUpdatedAt: null, roadmap })).rejects.toMatchObject({ code: expect.stringMatching(/FORBIDDEN|NOT_FOUND/) });
    expect(await app.getProjectRoadmap(project.slug, null)).toEqual({ roadmap: null, updatedAt: null });
    const hidden = await app.createSeedProject('owner', {
      slug: 'roadmap-hidden', name: 'Hidden', tagline: 'Synthetic', descriptionMarkdown: '', visibility: 'PRIVATE', kind: 'OPEN_SOURCE',
    });
    await app.updateProjectRoadmap('owner', hidden.slug, { expectedUpdatedAt: null, roadmap });
    for (const viewer of [null, 'other']) await expect(app.getProjectRoadmap(hidden.slug, viewer)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.getProjectRoadmap(hidden.slug, 'owner')).roadmap).toEqual(roadmap);
  });

  it('hides a private roadmap from a pending invitee until they join', async () => {
    const hidden = await app.createSeedProject('owner', {
      slug: 'roadmap-invite', name: 'Invite', tagline: 'Synthetic', descriptionMarkdown: '', visibility: 'PRIVATE', kind: 'OPEN_SOURCE',
    });
    await app.updateProjectRoadmap('owner', hidden.slug, { expectedUpdatedAt: null, roadmap });
    const invite = await app.inviteToProject('owner', hidden.id, 'other@roadmap.invalid', 'MEMBER');
    const before = await app.getProjectRoadmap(hidden.slug, 'other').catch((error: { code?: string }) => error.code);
    expect([{ roadmap: null, updatedAt: null }, 'NOT_FOUND']).toContainEqual(before);
    await expect(app.updateProjectRoadmap('other', hidden.slug, { expectedUpdatedAt: null, roadmap })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await app.acceptInvite('other', invite.token);
    expect((await app.getProjectRoadmap(hidden.slug, 'other')).roadmap).toEqual(roadmap);
  });

  it('reads a stored roadmap the parser refuses as none, keeping its token so it can be replaced', async () => {
    const saved = await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap });
    const broken = { vision: 'Only a vision' };
    if (app instanceof MultiplayerApp) app.db.projectRoadmaps.find((row) => row.projectId === project.id)!.roadmap = broken as never;
    else await ownerTestPool()!.query('UPDATE project_roadmaps SET roadmap=$2::jsonb WHERE project_id=$1', [project.id, JSON.stringify(broken)]);
    expect(await app.getProjectRoadmap(project.slug, 'owner')).toEqual({ roadmap: null, updatedAt: saved.updatedAt });
    expect((await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: saved.updatedAt, roadmap })).roadmap).toEqual(roadmap);
  });

  it('stores the largest roadmap the parser accepts', async () => {
    const wide = (n: number) => '語'.repeat(n);
    const largest: ProjectRoadmap = {
      vision: wide(1200),
      horizons: Array.from({ length: 4 }, () => ({ label: wide(60), summary: wide(800), goals: Array(8).fill(wide(240)) })),
      quarters: Array.from({ length: 8 }, () => ({ label: wide(60), status: 'later' as const, theme: wide(120), summary: wide(800), goals: Array(8).fill(wide(240)) })),
    };
    expect((await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap: largest })).roadmap).toEqual(largest);
  });

  it('rejects malformed roadmaps before saving anything', async () => {
    const bad: unknown[] = [
      { ...roadmap, vision: '   ' },
      { ...roadmap, vision: 'x'.repeat(1201) },
      { ...roadmap, extra: true },
      { ...roadmap, horizons: Array(5).fill(roadmap.horizons[0]) },
      { ...roadmap, quarters: [{ ...roadmap.quarters[0], status: 'soon' }] },
      { ...roadmap, quarters: [{ ...roadmap.quarters[0], goals: ['ok', ''] }] },
      { ...roadmap, horizons: [{ label: '5 years', summary: 'x' }] },
      { ...roadmap, vision: 'nul \u0000 inside' },
      { ...roadmap, vision: 'lone \uD800 surrogate' },
    ];
    for (const value of bad)
      await expect(app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap: value as ProjectRoadmap })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: 1.5, roadmap } as never)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await app.getProjectRoadmap(project.slug, 'owner')).toEqual({ roadmap: null, updatedAt: null });
    // Emoji count as one character each, as people read them.
    const emoji = await app.updateProjectRoadmap('owner', project.slug, { expectedUpdatedAt: null, roadmap: { ...roadmap, vision: '🌱'.repeat(1200) } });
    expect([...emoji.roadmap!.vision].length).toBe(1200);
  });
});
