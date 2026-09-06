import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type Project } from '@multiplayer/server';
import { FollowedProjects } from '../components/tanduna/FollowedProjects';
import { loadFollowedProjectPublications } from '../lib/followed-project-publications';

const project = (id: string): Project => ({ id, slug: `project-${id}`, name: `Project ${id}`, tagline: 'Saved public project', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', status: 'ACTIVE', licenseSpdx: null, category: '', ownerUserId: 'owner', organizationId: null, descriptionMarkdown: '', coverObjectKey: null, createdAt: 1, archivedAt: null });
// Explicit query-result fixtures, never provider evidence or actual publication approval.
const plan = (id: string, projectId: string, publishedAt: number | null) => ({ id, projectId, proposalId: `poll-${id}`, status: 'PUBLISHED', publishedAt, createdAt: 9999, request: { snapshot: { approval: { title: `Frozen plan ${id}` }, tasks: [{}, {}] } } });
const reader = () => ({ listPublishedTaskPlans: vi.fn() });

describe('ordinary followed project published plan preview', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('does no reads for an empty follow list and preserves the useful Explore empty state', async () => {
    const app = reader(); const publications = await loadFollowedProjectPublications(app, [], 'viewer');
    expect(app.listPublishedTaskPlans).not.toHaveBeenCalled(); expect(publications.items).toEqual([]);
    const html = renderToStaticMarkup(React.createElement(FollowedProjects, { projects: [], publications: publications }));
    expect(html).toContain('No followed public projects to show.'); expect(html).toContain('href="/explore"'); expect(html).not.toContain('Published plans from followed projects');
  });

  it('caps projects, page size and rendered items without loading further pages or polls', async () => {
    const app = reader(); app.listPublishedTaskPlans.mockImplementation(async (slug: string) => ({ plans: [1, 2, 3, 4].map(n => plan(`${slug}-${n}`, slug.replace('project-', ''), n)), nextCursor: 'more' }));
    const publications = await loadFollowedProjectPublications(app, Array.from({ length: 8 }, (_, n) => project(String(n))), 'viewer');
    expect(app.listPublishedTaskPlans).toHaveBeenCalledTimes(5);
    expect(app.listPublishedTaskPlans.mock.calls).toEqual(Array.from({ length: 5 }, (_, n) => [`project-${n}`, 'viewer', { limit: 3 }]));
    expect(publications.items).toHaveLength(6); expect(publications).toMatchObject({ checkedProjects: 5, totalProjects: 8, failedProjects: 0 });
    expect(publications.items.every(item => !item.id.endsWith('-4'))).toBe(true);
  });

  it('uses saved publication dates and frozen titles, sorts newest first and links to the saved originating poll', async () => {
    const app = reader(); app.listPublishedTaskPlans.mockResolvedValue({ plans: [plan('old', 'a', 1000), plan('new', 'a', 2000)], nextCursor: null });
    const publications = await loadFollowedProjectPublications(app, [project('a')], 'viewer');
    expect(publications.items).toEqual([{ id: 'new', projectName: 'Project a', title: 'Frozen plan new', href: '/p/project-a/proposals/poll-new', publishedAt: 2000, taskCount: 2 }, { id: 'old', projectName: 'Project a', title: 'Frozen plan old', href: '/p/project-a/proposals/poll-old', publishedAt: 1000, taskCount: 2 }]);
    const html = renderToStaticMarkup(React.createElement(FollowedProjects, { projects: [project('a')], publications: publications }));
    expect(html).toContain('dateTime="1970-01-01T00:00:02.000Z"'); expect(html).toContain('UTC'); expect(html).toContain('href="/p/project-a/proposals/poll-new"'); expect(html).toContain('href="/projects/project-a"'); expect(html).toContain('Published plans from followed projects');
  });

  it('does not substitute creation time or invent publication for missing dates and nonpublished rows', async () => {
    const app = reader(); app.listPublishedTaskPlans.mockResolvedValue({ plans: [plan('missing', 'a', null), { ...plan('draft', 'a', 10), status: 'SUBMITTED' }, plan('wrong-project', 'other', 100)], nextCursor: null });
    expect((await loadFollowedProjectPublications(app, [project('a')], 'viewer')).items).toEqual([]);
  });

  it('keeps partial results and reports failed reads rather than treating them as no activity', async () => {
    const app = reader(); app.listPublishedTaskPlans.mockRejectedValueOnce(new Error('Ordinary fixture outage')).mockResolvedValueOnce({ plans: [plan('saved', 'b', 1000)], nextCursor: null });
    const publications = await loadFollowedProjectPublications(app, [project('a'), project('b')], 'viewer');
    expect(publications).toMatchObject({ failedProjects: 1 }); expect(publications.items).toHaveLength(1);
    const html = renderToStaticMarkup(React.createElement(FollowedProjects, { projects: [project('a'), project('b')], publications: publications }));
    expect(html).toContain('Some followed projects could not be checked.'); expect(html).toContain('Reload Home to retry'); expect(html).not.toContain('No published plans in this preview.');
  });

  it('retries fresh reads after a failure and displays the confirmed result without caching an empty preview', async () => {
    const app = reader(); app.listPublishedTaskPlans.mockRejectedValueOnce(new Error('Temporary fixture failure')).mockResolvedValueOnce({ plans: [plan('recovered', 'a', 1000)], nextCursor: null });
    expect(await loadFollowedProjectPublications(app, [project('a')], 'viewer')).toMatchObject({ items: [], failedProjects: 1 });
    const recovered = await loadFollowedProjectPublications(app, [project('a')], 'viewer');
    expect(recovered.failedProjects).toBe(0); expect(recovered.items[0]?.title).toBe('Frozen plan recovered'); expect(app.listPublishedTaskPlans).toHaveBeenCalledTimes(2);
  });

  it('shows capped coverage and distinct empty versus total-failure states', () => {
    const projects = Array.from({ length: 8 }, (_, n) => project(String(n)));
    const empty = renderToStaticMarkup(React.createElement(FollowedProjects, { projects: projects, publications: { items: [], checkedProjects: 5, totalProjects: 8, failedProjects: 0 } }));
    expect(empty).toContain('Checking the first 5 of your 8 followed projects listed above.'); expect(empty).toContain('No published plans in this preview.'); expect(empty).toContain('Following a project does not join it.');
    const failed = renderToStaticMarkup(React.createElement(FollowedProjects, { projects: projects, publications: { items: [], checkedProjects: 5, totalProjects: 8, failedProjects: 5 } }));
    expect(failed).toContain('Published plans could not be loaded.'); expect(failed).not.toContain('No published plans in this preview.');
  });

  it('uses actual saved follows separately from membership and removes their preview reads after unfollow', async () => {
    const app = new MultiplayerApp();
    await app.createSeedUser({ id: 'owner', email: 'activity-owner@local.test', username: 'activity_owner', displayName: 'Owner', password: 'password123' });
    await app.createSeedUser({ id: 'viewer', email: 'activity-viewer@local.test', username: 'activity_viewer', displayName: 'Viewer', password: 'password123' });
    const saved = await app.createSeedProject('owner', { name: 'Activity fixture', slug: 'activity-fixture', tagline: 'Local only', descriptionMarkdown: 'Fixture', kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: null });
    await app.followProject('viewer', saved.id);
    expect(await app.listActorProjects('viewer')).toEqual([]);
    const first = await app.listFollowedPublicProjects('viewer'); expect(first.map(p => p.id)).toEqual([saved.id]);
    const read = vi.spyOn(app, 'listPublishedTaskPlans');
    expect((await loadFollowedProjectPublications(app, first, 'viewer')).items).toEqual([]); expect(read).toHaveBeenCalledTimes(1);
    await app.unfollowProject('viewer', saved.id); read.mockClear();
    const after = await app.listFollowedPublicProjects('viewer'); expect(after).toEqual([]);
    expect((await loadFollowedProjectPublications(app, after, 'viewer')).items).toEqual([]); expect(read).not.toHaveBeenCalled(); expect(await app.listActorProjects('viewer')).toEqual([]);
  });
});
