import React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Browser tabs and shared links say what the page is. Titles are read as an anonymous
 * visitor, so a project or quest the public cannot open is never named in one.
 */
const reads = vi.hoisted(() => [] as unknown[][]);
const app = vi.hoisted(() => ({
  getPublicProject: async (slug: string, viewerId: string | null) => {
    reads.push([slug, viewerId]);
    if (slug !== 'demo') throw new Error('Project not found');
    return { slug, name: 'Demo', tagline: 'A demo project.' };
  },
  getScopedTask: async (slug: string, taskId: string, viewerId: string | null) => {
    reads.push([slug, taskId, viewerId]);
    if (taskId !== 'tsk_1') throw new Error('Task not found');
    return { project: { name: 'Demo' }, task: { title: 'Export to WebM', fields: { goal: 'The timeline exports as WebM.' } } };
  },
  getPublicProfile: async (username: string) => ({ username, displayName: 'Ada', bio: username === 'ada' ? 'I write compilers.' : 'Ada on Tanduna' }),
}));
vi.mock('../lib/app-instance', () => ({ getApp: async () => app, saveApp: async () => {} }));

const params = <T>(value: T) => ({ params: Promise.resolve(value) });

describe('page titles', () => {
  // The pages are imported here for their metadata; their components expect a global React.
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => reads.splice(0));

  it('names the project, its roadmap, the quest and the person', async () => {
    const project = await import('../app/projects/[projectSlug]/page');
    const roadmap = await import('../app/projects/[projectSlug]/roadmap/page');
    const quest = await import('../app/projects/[projectSlug]/tasks/[taskId]/page');
    const profile = await import('../app/u/[username]/page');

    expect(await project.generateMetadata(params({ projectSlug: 'demo' }))).toEqual({ title: 'Demo · Tanduna', description: 'A demo project.' });
    expect(await roadmap.generateMetadata(params({ projectSlug: 'demo' }))).toEqual({ title: 'Demo roadmap · Tanduna', description: 'A demo project.' });
    expect(await quest.generateMetadata(params({ projectSlug: 'demo', taskId: 'tsk_1' }))).toEqual({
      title: 'Export to WebM · Demo · Tanduna',
      description: 'The timeline exports as WebM.',
    });
    expect(await profile.generateMetadata(params({ username: 'ada' }))).toEqual({ title: 'Ada (@ada) · Tanduna', description: 'I write compilers.' });
    // The bio an account starts with was not written by the person, so it describes nothing.
    expect(await profile.generateMetadata(params({ username: 'newcomer' }))).toEqual({ title: 'Ada (@newcomer) · Tanduna' });
    expect(reads.map((read) => read.at(-1))).toEqual([null, null, null]);
  });

  it('leaves what the public cannot open unnamed', async () => {
    const project = await import('../app/projects/[projectSlug]/page');
    const quest = await import('../app/projects/[projectSlug]/tasks/[taskId]/page');
    expect(await project.generateMetadata(params({ projectSlug: 'secret' }))).toEqual({});
    expect(await quest.generateMetadata(params({ projectSlug: 'demo', taskId: 'tsk_draft' }))).toEqual({});
  });

  it('titles the work pages by section and project', async () => {
    const layout = await import('../app/p/[projectSlug]/layout');
    expect(await layout.generateMetadata(params({ projectSlug: 'demo' }))).toEqual({
      title: { default: 'Demo · Tanduna', template: '%s · Demo · Tanduna' },
    });
    expect(await layout.generateMetadata(params({ projectSlug: 'secret' }))).toEqual({
      title: { default: 'Tanduna', template: '%s · Tanduna' },
    });
    expect((await import('../app/p/[projectSlug]/tasks/page')).metadata.title).toBe('Quests');
    expect((await import('../app/p/[projectSlug]/members/page')).metadata.title).toBe('Members');
  });

  it('names the signed-in pages and the project list', async () => {
    expect((await import('../app/explore/page')).metadata.title).toBe('Projects · Tanduna');
    expect((await import('../app/app/page')).metadata.title).toBe('Home · Tanduna');
    expect((await import('../app/app/quests/page')).metadata.title).toBe('My quests · Tanduna');
    expect((await import('../app/app/review/page')).metadata.title).toBe('Review · Tanduna');
    expect((await import('../app/app/inbox/page')).metadata.title).toBe('Inbox · Tanduna');
    expect((await import('../app/app/projects/new/page')).metadata.title).toBe('New project · Tanduna');
    expect((await import('../app/app/settings/profile/page')).metadata.title).toBe('Profile settings · Tanduna');
  });
});
