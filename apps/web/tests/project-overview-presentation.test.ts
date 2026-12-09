import { DomainError } from '@multiplayer/domain';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProjectHome from '../app/p/[projectSlug]/page';
import { ProjectPeople } from '../components/tanduna/ProjectNav';
import { readinessLink, taskReadiness } from '../components/tanduna/ProjectWorkList';
import { filterSavedTasks, readTaskFilters } from '../lib/task-filters';
import type { TaskSummary } from '@multiplayer/server';
import { ProjectOverviewPresentation } from '../components/tanduna/ProjectOverviewPresentation';

const fixture = vi.hoisted(() => ({
  actor: vi.fn(),
  app: {
    getProjectProgress: vi.fn(), listProjectHome: vi.fn(), listProjectTasks: vi.fn(), listProjectProposals: vi.fn(), listProjectPulls: vi.fn(), listProjectReleases: vi.fn(), listProjectBuildSlots: vi.fn(), loadProjectWorkspace: vi.fn(), getProjectRepositoryConnection: vi.fn(), listProjectMedia: vi.fn(), capabilitiesFor: vi.fn(), listPublishedTaskPlanHeaders: vi.fn(), getPublishedTaskPlanTaskPage: vi.fn(), listPublishedTaskPlans: vi.fn(), canEditProjectIdentity: vi.fn(),
  },
}));
vi.mock('../lib/actor', () => ({ currentActor: fixture.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fixture.app }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => '/p/fixture', notFound: () => { throw new Error('Not found'); } }));
const project = { id: 'project', slug: 'fixture', name: 'Overview fixture', tagline: 'Saved project context', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null, category: 'Tools', ownerUserId: 'not-a-presentation-field', descriptionMarkdown: 'Not rendered on overview' };
const task = (index: number) => ({ id: `task-${index}`, title: `Saved task ${index}`, status: 'READY', revision: 2, revisionHash: 'saved-hash', projectId: 'project', acceptanceCriteria: ['Criterion'], claim: null, modelRequirement: null });
const page = () => ProjectHome({ params: Promise.resolve({ projectSlug: 'fixture' }), searchParams: Promise.resolve({ github: 'connected' }) });

describe('ordinary project overview presentation boundary', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React); vi.clearAllMocks(); fixture.actor.mockResolvedValue(null);
    fixture.app.listProjectHome.mockResolvedValue({ project, memberCount: 0, runs: [] });
    fixture.app.getProjectProgress.mockResolvedValue({ project, progress: { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0 }, waves: { total: 0, done: 0 }, originalBaseline: null });
    fixture.app.listProjectTasks.mockResolvedValue({ tasks: [] }); fixture.app.listProjectProposals.mockResolvedValue({ proposals: [] }); fixture.app.listProjectPulls.mockResolvedValue({ pulls: [] }); fixture.app.listProjectReleases.mockResolvedValue({ releases: [] });
    fixture.app.listProjectBuildSlots.mockResolvedValue({ activeCount: 0, max: 3 }); fixture.app.loadProjectWorkspace.mockResolvedValue({ members: [], channels: [] }); fixture.app.getProjectRepositoryConnection.mockResolvedValue(null); fixture.app.listProjectMedia.mockResolvedValue([]); fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect'])); fixture.app.listPublishedTaskPlanHeaders.mockResolvedValue({ plans: [], nextCursor: null, reset: false }); fixture.app.canEditProjectIdentity.mockResolvedValue(false);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('retains all scoped reads and sends resolved plain display data without actor or project internals', async () => {
    const element = await page();
    expect(element.type).toBe(ProjectOverviewPresentation);
    expect(JSON.parse(JSON.stringify(element.props))).toEqual(element.props);
    expect(element.props).not.toHaveProperty('children'); expect(element.props).not.toHaveProperty('user'); expect(element.props.project).not.toHaveProperty('ownerUserId'); expect(element.props.project).not.toHaveProperty('descriptionMarkdown');
    for (const name of ['getProjectProgress', 'listProjectHome', 'listProjectTasks', 'listProjectProposals', 'listProjectPulls', 'listProjectReleases', 'listProjectBuildSlots', 'loadProjectWorkspace', 'getProjectRepositoryConnection', 'listProjectMedia'] as const) expect(fixture.app[name]).toHaveBeenCalledExactlyOnceWith('fixture', null);
    expect(fixture.app.capabilitiesFor).not.toHaveBeenCalled();
    const html = renderToStaticMarkup(element);
    for (const text of ['Overview fixture', 'Proposals', 'Quests', 'Releases', 'Details', 'Members', 'No proposals yet.', 'No open quests.', 'Sign in']) expect(html).toContain(text);
    expect(html).toContain('href="/auth/sign-in?next=%2Fprojects%2Ffixture"'); expect(html).toContain('href="/projects/fixture"');
  });

  it.each([null, 'member'])('shows one aggregate Roadmap link from a bounded published-header read for viewer %s', async (viewerId) => {
    fixture.actor.mockResolvedValue(viewerId ? { id: viewerId } : null);
    fixture.app.listProjectHome.mockResolvedValue({ project: { ...project, visibility: viewerId ? 'PRIVATE' : 'PUBLIC' }, memberCount: 1, runs: [] });
    fixture.app.listPublishedTaskPlanHeaders.mockResolvedValue({ plans: [{ id: 'saved-plan', title: 'Header not sent to browser', taskCount: 90, waves: [{ id: 'wave', name: 'Private header detail' }] }], nextCursor: 'unused-page', reset: false });
    const element = await page();
    expect(fixture.app.listPublishedTaskPlanHeaders).toHaveBeenCalledExactlyOnceWith('fixture', viewerId, { limit: 1 });
    expect(fixture.app.listPublishedTaskPlans).not.toHaveBeenCalled();
    expect(fixture.app.getPublishedTaskPlanTaskPage).not.toHaveBeenCalled();
    expect(element.props.hasPublishedPlan).toBe(true);
    expect(JSON.stringify(element.props)).not.toMatch(/Header not sent|Private header detail|unused-page|saved-plan/);
    const html = renderToStaticMarkup(element);
    expect(html.match(/href="\/projects\/fixture\/roadmap"/g)).toHaveLength(1);
    expect(html).toMatch(/href="\/projects\/fixture\/roadmap"[^>]*>Roadmap</);
    expect(html.indexOf('href="/projects/fixture/roadmap"')).toBeGreaterThan(html.indexOf('id="decisions-title"'));
    expect(html.indexOf('href="/projects/fixture/roadmap"')).toBeLessThan(html.indexOf('id="work-title"'));
  });

  it('does not infer a published direction from approved proposals or task rows', async () => {
    fixture.app.listProjectProposals.mockResolvedValue({ proposals: [{ id: 'approved', title: 'Approved but not published', status: 'DECIDED_APPROVED' }] });
    fixture.app.listProjectTasks.mockResolvedValue({ tasks: [task(1)] });
    const element = await page();
    expect(element.props.hasPublishedPlan).toBe(false);
    expect(renderToStaticMarkup(element)).not.toContain('href="/projects/fixture/roadmap"');
    expect(renderToStaticMarkup(element)).toContain('Nothing open.');
  });

  it('preserves project and header denials without rendering a Roadmap', async () => {
    fixture.app.listProjectHome.mockRejectedValueOnce(new DomainError('PRIVATE_PROJECT', 'Private project title'));
    await expect(page()).rejects.toThrow('Not found');
    expect(fixture.app.listPublishedTaskPlanHeaders).not.toHaveBeenCalled();
    fixture.app.listPublishedTaskPlanHeaders.mockRejectedValueOnce(new DomainError('FORBIDDEN', 'Private plan title'));
    await expect(page()).rejects.toThrow('Not found');
  });

  it('preserves populated list ordering, limits, saved labels and real destinations in SSR', async () => {
    fixture.app.listProjectTasks.mockResolvedValue({ tasks: Array.from({ length: 10 }, (_, index) => task(index)) });
    fixture.app.listProjectProposals.mockResolvedValue({ proposals: [
      { id: 'first', title: 'First saved proposal', status: 'DISCUSSION', pollPolicy: { roleWeights: {}, roleWeightCap: 0, tenureWeightPerUnit: 0, tenureWeightCap: 0 }, voteOpenedAt: null, advisory: null },
      { id: 'second', title: 'Second saved proposal', status: 'VOTING', pollPolicy: { roleWeights: {}, roleWeightCap: 0, tenureWeightPerUnit: 0, tenureWeightCap: 0 }, voteOpenedAt: 1788652800000, advisory: { recommendation: 'Not transported' } },
    ] });
    fixture.app.listProjectHome.mockResolvedValue({ project, memberCount: 1, runs: [{ id: 'run', taskId: 'task-1', status: 'RUNNING', branch: null }] });
    fixture.app.listProjectPulls.mockResolvedValue({ pulls: [1, 5].map(number => ({ id: `pull-${number}`, number, title: `Saved pull ${number}`, draft: true, state: 'OPEN', htmlUrl: `https://github.com/fixture/repo/pull/${number}` })) });
    fixture.app.listProjectReleases.mockResolvedValue({ releases: [{ id: 'release', title: 'Saved release', body: 'Recorded release notes', tag: 'v0' }] });
    fixture.app.loadProjectWorkspace.mockResolvedValue({ members: [{ userId: 'member', displayName: 'A member', role: 'CONTRIBUTOR', sponsored: false }], channels: [{ id: 'channel', name: 'general' }] });
    const element = await page(); const html = renderToStaticMarkup(element);
    expect(element.props.openTasks).toHaveLength(8); expect(element.props.openTaskCount).toBe(10);
    expect(element.props.availableTasks.map((row: { id: string }) => row.id)).toEqual(['task-0', 'task-1', 'task-2', 'task-3', 'task-4']);
    expect(element.props.availableCount).toBe(10);
    expect(html).toContain('Showing 5 of 10.'); expect(html).not.toContain('Saved task 5');
    expect(html).toContain('href="/p/fixture/tasks?available=1"');
    expect(html.indexOf('Second saved proposal')).toBeLessThan(html.indexOf('First saved proposal'));
    expect(html).toContain('>Voting<'); expect(html).toContain('>Discussion<'); expect(element.props.openProposals[0]).not.toHaveProperty('advisory');
    expect(element.props.openPullCount).toBe(2);
    expect(element.props.pullCount).toBe(2); expect(element.props.releaseCount).toBe(1);
    expect(element.props.activeRunCount).toBe(1);
    expect(html).not.toContain('Saved pull 5'); expect(html).not.toContain('Recorded release notes');
    for (const href of ['/p/fixture/tasks/task-1', '/p/fixture/builds', '/p/fixture/proposals/second', '/p/fixture/releases', '/p/fixture/pulls', '/p/fixture/treasury', '/p/fixture/members']) expect(html).toContain(`href="${href}"`);
  });

  it('keeps the member next step and repository capability on the server', async () => {
    fixture.actor.mockResolvedValue({ id: 'member', email: 'not-presentation@example.test' }); fixture.app.listProjectTasks.mockResolvedValue({ tasks: [task(1)] }); fixture.app.loadProjectWorkspace.mockResolvedValue({ members: [{ userId: 'member', displayName: 'A member', role: 'MAINTAINER', sponsored: false }], channels: [] });
    const element = await page(); const html = renderToStaticMarkup(element);
    expect(fixture.app.capabilitiesFor).toHaveBeenCalledExactlyOnceWith('member', project);
    expect(element.props).toMatchObject({ signedIn: true, membershipRole: 'MAINTAINER', canConnect: true, callbackStatus: 'connected' });
    expect(html).toContain('Pick a Ready quest'); expect(html).not.toContain('href="/p/fixture/proposals/new"'); expect(element.props).not.toHaveProperty('canPropose'); expect(html).not.toContain('not-presentation@example.test');
  });

  it('breaks a long repository name after the owner, never inside a word', async () => {
    fixture.app.getProjectRepositoryConnection.mockResolvedValue({ id: 'repo', fullName: 'thepianistdirector/manyfold-lands', htmlUrl: 'https://github.com/thepianistdirector/manyfold-lands', defaultBranch: 'main', visibility: 'PUBLIC', licenseSpdx: null });
    const html = renderToStaticMarkup(await page());
    expect(html).toContain('thepianistdirector/<wbr/>manyfold-lands');
    expect(html).not.toMatch(/class="[^"]*break-all[^"]*"[^>]*>thepianistdirector/);
  });

  it('leaves the directory off overview while preserving presorted and ordinary People consumers', async () => {
    const members = [{ userId: 'zed', displayName: 'Zed', role: 'CONTRIBUTOR', sponsored: false }, { userId: 'asa', displayName: 'Åsa', role: 'CONTRIBUTOR', sponsored: false }];
    fixture.app.loadProjectWorkspace.mockResolvedValue({ members, channels: [] });
    const element = await page();
    expect(element.props).not.toHaveProperty('members'); expect(element.props).not.toHaveProperty('channels');
    expect(members.map(member => member.displayName)).toEqual(['Zed', 'Åsa']);
    const swedish = new Intl.Collator('sv-SE');
    expect(swedish.compare('Åsa', 'Zed')).toBeGreaterThan(0);
    vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, other: string) { return swedish.compare(String(this), other); });
    const html = renderToStaticMarkup(element);
    expect(html).not.toContain('Åsa'); expect(html).not.toContain('Zed');
    const presortedCaller = renderToStaticMarkup(React.createElement(ProjectPeople, { slug: 'fixture', members: [members[1]!, members[0]!], presorted: true }));
    expect(presortedCaller.indexOf('Åsa')).toBeLessThan(presortedCaller.indexOf('Zed'));
    const ordinaryCaller = renderToStaticMarkup(React.createElement(ProjectPeople, { slug: 'fixture', members }));
    expect(ordinaryCaller.indexOf('Zed')).toBeLessThan(ordinaryCaller.indexOf('Åsa'));
  });

  it('returns only the scoped gallery and gates edit controls by current capability', async () => {
    const images = [{ id: 'pmed_cover', projectId: 'project', contentType: 'image/png', byteSize: 80, altText: 'Saved cover', caption: 'Concept sketch', isReference: true, position: 0, createdAt: 1, expiresAt: null }];
    fixture.app.listProjectMedia.mockResolvedValue(images);
    const publicElement = await page();
    expect(fixture.app.listProjectMedia).toHaveBeenLastCalledWith('fixture', null);
    expect(publicElement.props.images).toEqual(images);
    expect(publicElement.props.canEditImages).toBe(false);
    const publicHtml = renderToStaticMarkup(publicElement);
    expect(publicHtml).toContain('/api/v1/project-media/pmed_cover');
    expect(publicHtml).toContain('Saved cover');
    expect(publicHtml).toContain('Concept sketch');
    expect(publicHtml).not.toContain('Edit images');
    expect(fixture.app.canEditProjectIdentity).not.toHaveBeenCalled();
    expect(publicHtml).not.toContain('href="/p/fixture/details"');
    fixture.actor.mockResolvedValue({ id: 'member' });
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect']));
    expect((await page()).props.canEditImages).toBe(false);
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['project.configure']));
    const configured = await page();
    expect(fixture.app.listProjectMedia).toHaveBeenLastCalledWith('fixture', 'member');
    expect(configured.props.canEditImages).toBe(true);
    const configuredHtml = renderToStaticMarkup(configured);
    expect(configuredHtml.split('href="/p/fixture/images"')).toHaveLength(2);
    expect(configuredHtml).toContain('<summary>Presentation</summary>');
    expect(configuredHtml.indexOf('<summary>Presentation</summary>')).toBeLessThan(configuredHtml.indexOf('href="/p/fixture/images"'));
    expect(configuredHtml).not.toContain('href="/p/fixture/details"');
    fixture.app.canEditProjectIdentity.mockResolvedValue(true);
    const identityEditor = await page();
    expect(fixture.app.canEditProjectIdentity).toHaveBeenLastCalledWith('member', 'fixture');
    expect(identityEditor.props.canEditDetails).toBe(true);
    expect(renderToStaticMarkup(identityEditor).split('href="/p/fixture/details"')).toHaveLength(2);
  });

  it('collapses a denied gallery read before any public presentation is returned', async () => {
    for (const code of ['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'] as const) {
      fixture.app.listProjectMedia.mockRejectedValue(new DomainError(code, 'Private gallery title'));
      await expect(page()).rejects.toThrow('Not found');
    }
    expect(fixture.app.capabilitiesFor).not.toHaveBeenCalled();
  });

  it('keeps mixed underway/backlog link wording consistent with the saved filter', () => {
    const tasks = [{ ...task(1), status: 'IN_PROGRESS' }, { ...task(2), status: 'BACKLOG' }] as TaskSummary[];
    const link = readinessLink(taskReadiness(tasks), '/p/fixture/tasks');
    const shown = filterSavedTasks(tasks, readTaskFilters(Object.fromEntries(new URL(link.href, 'https://local.invalid').searchParams)));
    if (link.href.includes('available=1')) {
      expect(link.label).not.toMatch(/underway/i);
      expect(shown.map(row => row.id)).toContain('task-2');
    } else {
      expect(shown.map(row => row.id)).toContain('task-1');
    }
    expect(readinessLink(taskReadiness([tasks[1]!]), '/p/fixture/tasks').href).toBe('/p/fixture/tasks?available=1');
  });

});
