import { DomainError } from '@multiplayer/domain';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProjectHome from '../app/p/[projectSlug]/page';
import { ProjectPeople } from '../components/tanduna/ProjectNav';
import { ProjectOverviewPresentation } from '../components/tanduna/ProjectOverviewPresentation';

const fixture = vi.hoisted(() => ({
  actor: vi.fn(),
  app: {
    listProjectHome: vi.fn(), listProjectTasks: vi.fn(), listProjectProposals: vi.fn(), listProjectPulls: vi.fn(), listProjectReleases: vi.fn(), listProjectBuildSlots: vi.fn(), loadProjectWorkspace: vi.fn(), getProjectRepositoryConnection: vi.fn(), listProjectMedia: vi.fn(), capabilitiesFor: vi.fn(),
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
    fixture.app.listProjectTasks.mockResolvedValue({ tasks: [] }); fixture.app.listProjectProposals.mockResolvedValue({ proposals: [] }); fixture.app.listProjectPulls.mockResolvedValue({ pulls: [] }); fixture.app.listProjectReleases.mockResolvedValue({ releases: [] });
    fixture.app.listProjectBuildSlots.mockResolvedValue({ activeCount: 0, max: 3 }); fixture.app.loadProjectWorkspace.mockResolvedValue({ members: [], channels: [] }); fixture.app.getProjectRepositoryConnection.mockResolvedValue(null); fixture.app.listProjectMedia.mockResolvedValue([]); fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect']));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('retains all scoped reads and sends resolved plain display data without actor or project internals', async () => {
    const element = await page();
    expect(element.type).toBe(ProjectOverviewPresentation);
    expect(JSON.parse(JSON.stringify(element.props))).toEqual(element.props);
    expect(element.props).not.toHaveProperty('children'); expect(element.props).not.toHaveProperty('user'); expect(element.props.project).not.toHaveProperty('ownerUserId'); expect(element.props.project).not.toHaveProperty('descriptionMarkdown');
    for (const name of ['listProjectHome', 'listProjectTasks', 'listProjectProposals', 'listProjectPulls', 'listProjectReleases', 'listProjectBuildSlots', 'loadProjectWorkspace', 'getProjectRepositoryConnection', 'listProjectMedia'] as const) expect(fixture.app[name]).toHaveBeenCalledExactlyOnceWith('fixture', null);
    expect(fixture.app.capabilitiesFor).not.toHaveBeenCalled();
    const html = renderToStaticMarkup(element);
    for (const text of ['Overview fixture', 'Decisions', 'Work', 'Execution', 'Review', 'Releases', 'Properties', 'People', 'Discuss', 'No proposals yet.', 'No open tasks.', 'No runs yet.', 'No pull requests yet.', 'No releases yet.', 'Sign in to join']) expect(html).toContain(text);
    expect(html).toContain('href="/auth/sign-in"'); expect(html).toContain('href="/projects/fixture"');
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
    expect(html).toContain('Showing 8 of 10 open tasks.'); expect(html).not.toContain('Saved task 8');
    expect(html.indexOf('Second saved proposal')).toBeLessThan(html.indexOf('First saved proposal'));
    expect(html).toContain('Voting since'); expect(html).toContain('UTC'); expect(html).toContain('Equal weights'); expect(html).toContain('Recommendation saved'); expect(element.props.openProposals[0]).not.toHaveProperty('advisory');
    expect(html.indexOf('Saved pull 5')).toBeLessThan(html.indexOf('Saved pull 1'));
    for (const href of ['/p/fixture/tasks/task-1', '/p/fixture/runs/run', '/p/fixture/proposals/second', '/projects/fixture/releases/release', '/p/fixture/channels/channel', '/p/fixture/members']) expect(html).toContain(`href="${href}"`);
  });

  it('keeps the member next step and repository capability on the server', async () => {
    fixture.actor.mockResolvedValue({ id: 'member', email: 'not-presentation@example.test' }); fixture.app.listProjectTasks.mockResolvedValue({ tasks: [task(1)] }); fixture.app.loadProjectWorkspace.mockResolvedValue({ members: [{ userId: 'member', displayName: 'A member', role: 'MAINTAINER', sponsored: false }], channels: [] });
    const element = await page(); const html = renderToStaticMarkup(element);
    expect(fixture.app.capabilitiesFor).toHaveBeenCalledExactlyOnceWith('member', project);
    expect(element.props).toMatchObject({ signedIn: true, membershipRole: 'MAINTAINER', canConnect: true, callbackStatus: 'connected' });
    expect(html).toContain('Pick a Ready task'); expect(html).toContain('New proposal'); expect(html).not.toContain('not-presentation@example.test');
  });

  it('retains the server order for same-role names when browser collation would differ', async () => {
    const members = [{ userId: 'zed', displayName: 'Zed', role: 'CONTRIBUTOR', sponsored: false }, { userId: 'asa', displayName: 'Åsa', role: 'CONTRIBUTOR', sponsored: false }];
    fixture.app.loadProjectWorkspace.mockResolvedValue({ members, channels: [] });
    const element = await page();
    expect(element.props.members.map((member: { displayName: string }) => member.displayName)).toEqual(['Åsa', 'Zed']);
    expect(members.map(member => member.displayName)).toEqual(['Zed', 'Åsa']);
    const swedish = new Intl.Collator('sv-SE');
    expect(swedish.compare('Åsa', 'Zed')).toBeGreaterThan(0);
    vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, other: string) { return swedish.compare(String(this), other); });
    const html = renderToStaticMarkup(element);
    expect(html.indexOf('Åsa')).toBeLessThan(html.indexOf('Zed'));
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
    fixture.actor.mockResolvedValue({ id: 'member' });
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect']));
    expect((await page()).props.canEditImages).toBe(false);
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['project.configure']));
    const configured = await page();
    expect(fixture.app.listProjectMedia).toHaveBeenLastCalledWith('fixture', 'member');
    expect(configured.props.canEditImages).toBe(true);
    expect(renderToStaticMarkup(configured)).toContain('href="/p/fixture/images"');
  });

  it('collapses a denied gallery read before any public presentation is returned', async () => {
    for (const code of ['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'] as const) {
      fixture.app.listProjectMedia.mockRejectedValue(new DomainError(code, 'Private gallery title'));
      await expect(page()).rejects.toThrow('Not found');
    }
    expect(fixture.app.capabilitiesFor).not.toHaveBeenCalled();
  });

});
