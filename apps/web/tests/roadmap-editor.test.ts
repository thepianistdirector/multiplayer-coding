import { DomainError } from '@multiplayer/domain';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  actor: vi.fn(), persist: vi.fn(), revalidate: vi.fn(),
  app: { getPublicProject: vi.fn(), capabilitiesFor: vi.fn(), getProjectRoadmap: vi.fn(), updateProjectRoadmap: vi.fn() },
}));
vi.mock('../lib/actor', () => ({ currentActor: fixture.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fixture.app, saveApp: fixture.persist }));
vi.mock('next/cache', () => ({ revalidatePath: fixture.revalidate }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('Not found'); } }));

const roadmap = {
  vision: 'Open a map of the night sky on any phone.',
  horizons: [{ label: '3 years', summary: 'Use the map offline.', goals: ['All 88 constellations', 'Works at sea'] }],
  quarters: [{ label: 'Q1', status: 'now' as const, theme: 'Make stars easy to find', summary: '', goals: [] }],
};
const view = { roadmap, updatedAt: 21 };
const page = async () => {
  const { default: Editor } = await import('../app/projects/[projectSlug]/settings/(work)/roadmap/page');
  return Editor({ params: Promise.resolve({ projectSlug: 'atlas' }) });
};
const action = () => import('../app/projects/[projectSlug]/settings/(work)/roadmap/actions');

describe('project roadmap editing', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    vi.resetAllMocks();
    fixture.actor.mockResolvedValue({ id: 'owner' });
    fixture.app.getPublicProject.mockResolvedValue({ id: 'prj_atlas', name: 'Atlas', slug: 'atlas' });
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['project.configure']));
    fixture.app.getProjectRoadmap.mockResolvedValue(view);
    fixture.app.updateProjectRoadmap.mockResolvedValue(view);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens the current version as an editable draft without writing', async () => {
    const html = renderToStaticMarkup(await page());
    expect(html).toContain(roadmap.vision);
    expect(html).toContain('3 years');
    expect(html).toContain('Q1');
    expect(html).toContain('Import JSON');
    expect(html).toContain('Download JSON');
    expect(html).toContain('Preview roadmap');
    expect(html).not.toContain('Save roadmap');
    expect(fixture.app.getProjectRoadmap).toHaveBeenCalledWith('atlas', 'owner');
    expect(fixture.app.updateProjectRoadmap).not.toHaveBeenCalled();
  });

  it('refuses visitors and members with only repo access before reading a draft', async () => {
    fixture.actor.mockResolvedValueOnce(null);
    await expect(page()).rejects.toThrow('Not found');
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect']));
    await expect(page()).rejects.toThrow('Not found');
    expect(fixture.app.getProjectRoadmap).not.toHaveBeenCalled();
    const { saveRoadmap } = await action();
    expect((await saveRoadmap('atlas', 42, roadmap)).status).toBe('unavailable');
    fixture.actor.mockResolvedValue(null);
    expect((await saveRoadmap('atlas', 42, roadmap)).status).toBe('unavailable');
    expect(fixture.app.updateProjectRoadmap).not.toHaveBeenCalled();
  });

  it('accepts the same file as MCP, including an empty quarter summary, and rejects unsafe replacements', async () => {
    const { importRoadmap, roadmapFile } = await import('../lib/roadmap-editor');
    expect(importRoadmap(roadmapFile(roadmap))).toEqual(roadmap);
    expect(importRoadmap('\uFEFF' + JSON.stringify(roadmap))).toEqual(roadmap);
    for (const invalid of ['null', '{', '[]', JSON.stringify({ ...roadmap, waves: [] }), JSON.stringify({ ...roadmap, vision: '   ' })]) {
      expect(() => importRoadmap(invalid)).toThrow();
    }
    const { saveRoadmap } = await action();
    for (const bad of [null, { ...roadmap, vision: '' }, { ...roadmap, quarters: [{}] }]) {
      expect((await saveRoadmap('atlas', null, bad)).status).toBe('invalid');
    }
    expect((await saveRoadmap('atlas', -1, roadmap)).status).toBe('invalid');
    expect(fixture.app.updateProjectRoadmap).not.toHaveBeenCalled();
  });

  it.each([null, 14])('writes once against the original token %s and returns the new one', async (token) => {
    const { saveRoadmap } = await action();
    expect(await saveRoadmap('atlas', token, roadmap)).toEqual({ status: 'saved', updatedAt: 21 });
    expect(fixture.app.updateProjectRoadmap).toHaveBeenCalledExactlyOnceWith('owner', 'atlas', { expectedUpdatedAt: token, roadmap });
    expect(fixture.persist).toHaveBeenCalledOnce();
    expect(fixture.revalidate).toHaveBeenCalledWith('/projects/atlas');
  });

  it('never retries a stale or uncertain edit or sends internal messages to the page', async () => {
    const { saveRoadmap } = await action();
    fixture.app.updateProjectRoadmap.mockRejectedValueOnce(new DomainError('CONFLICT', 'private detail'));
    expect(await saveRoadmap('atlas', 14, roadmap)).toEqual({ status: 'conflict' });
    expect(fixture.persist).not.toHaveBeenCalled();
    fixture.app.updateProjectRoadmap.mockRejectedValueOnce(new DomainError('FORBIDDEN', 'private detail'));
    expect(await saveRoadmap('atlas', 14, roadmap)).toEqual({ status: 'unavailable' });
    fixture.persist.mockRejectedValueOnce(new Error('private detail'));
    expect(await saveRoadmap('atlas', 14, roadmap)).toEqual({ status: 'unknown' });
    expect(fixture.app.updateProjectRoadmap).toHaveBeenCalledTimes(3);
    expect(fixture.app.getProjectRoadmap).not.toHaveBeenCalled();
  });
});
