import { DomainError } from '@multiplayer/domain';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProjectSettings from '../app/projects/[projectSlug]/settings/page';

const fixture = vi.hoisted(() => ({
  actor: vi.fn(),
  app: {
    getPublicProject: vi.fn(),
    capabilitiesFor: vi.fn(),
    canEditProjectIdentity: vi.fn(),
    getProjectRepositoryConnection: vi.fn(),
    getQuestRule: vi.fn(),
    getQuestPlanCapability: vi.fn(),
  },
}));
vi.mock('../lib/actor', () => ({ currentActor: fixture.actor, requireActor: fixture.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fixture.app }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => '/projects/fixture/settings',
  notFound: () => {
    throw new Error('Not found');
  },
  redirect: (url: string) => {
    throw new Error(`Redirect to ${url}`);
  },
}));

const project = { id: 'project', slug: 'fixture', name: 'Settings fixture', visibility: 'PUBLIC', status: 'ACTIVE' };
const connection = {
  id: 'repo',
  fullName: 'thepianistdirector/manyfold-lands',
  htmlUrl: 'https://github.com/thepianistdirector/manyfold-lands',
  defaultBranch: 'main',
  visibility: 'PUBLIC',
  licenseSpdx: null,
};
const editors = ['/projects/fixture/settings/details', '/projects/fixture/settings/story', '/projects/fixture/settings/roadmap', '/projects/fixture/settings/images'];
const page = (github?: string) =>
  ProjectSettings({
    params: Promise.resolve({ projectSlug: 'fixture' }),
    searchParams: Promise.resolve(github ? { github } : {}),
  });
const html = async (github?: string) => renderToStaticMarkup(await page(github));

describe('project settings', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    vi.clearAllMocks();
    fixture.actor.mockResolvedValue({ id: 'owner', displayName: 'Owner', username: 'owner' });
    fixture.app.getPublicProject.mockResolvedValue(project);
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect', 'project.configure']));
    fixture.app.canEditProjectIdentity.mockResolvedValue(true);
    fixture.app.getProjectRepositoryConnection.mockResolvedValue(connection);
    fixture.app.getQuestRule.mockResolvedValue({ requireQuest: false, canChange: true });
    fixture.app.getQuestPlanCapability.mockResolvedValue({ canPreview: false, canSave: false });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('shows a maintainer what they can change: repository, quest rule and the project page', async () => {
    const markup = await html();
    expect(markup).toMatch(/<h1[^>]*>Settings<\/h1>/);
    // A long repository name breaks after the owner, never inside a word.
    expect(markup).toContain('thepianistdirector/<wbr/>manyfold-lands');
    expect(markup).toContain('Pull requests without a quest');
    expect(markup).toContain('View project');
    expect(markup).toContain('aria-labelledby="project-page-title"');
    for (const href of editors) expect(markup.split(`href="${href}"`), href).toHaveLength(2);
    expect(fixture.app.getProjectRepositoryConnection).toHaveBeenCalledExactlyOnceWith('fixture', 'owner');
    expect(fixture.app.canEditProjectIdentity).toHaveBeenCalledExactlyOnceWith('owner', 'fixture');
  });

  it('links to waves and prerequisites only for a direct editor, including while saves are paused', async () => {
    const href = 'href="/projects/fixture/settings/plan"';
    expect(await html()).not.toContain(href);
    fixture.app.getQuestPlanCapability.mockResolvedValue({ canPreview: true, canSave: false });
    expect(await html()).toContain(href);
    expect(fixture.app.getQuestPlanCapability).toHaveBeenCalledWith('owner', 'fixture');
  });

  it('offers each editor only to someone the server would let in', async () => {
    fixture.app.capabilitiesFor.mockResolvedValue(new Set(['repo.connect']));
    fixture.app.canEditProjectIdentity.mockResolvedValue(false);
    fixture.app.getQuestRule.mockResolvedValue({ requireQuest: false, canChange: false });
    const markup = await html();
    for (const href of editors) expect(markup).not.toContain(`href="${href}"`);
    expect(markup).not.toContain('Project page');
    expect(markup).not.toContain('Pull requests without a quest');
  });

  it('has no story editor or quest rule on a private project', async () => {
    fixture.app.getPublicProject.mockResolvedValue({ ...project, visibility: 'PRIVATE' });
    const markup = await html();
    expect(markup).not.toContain('href="/projects/fixture/settings/story"');
    expect(markup).toContain('href="/projects/fixture/settings/images"');
    expect(fixture.app.getQuestRule).not.toHaveBeenCalled();
  });

  it('says how the trip to GitHub ended', async () => {
    vi.stubEnv('GITHUB_CONNECTION_MODE', 'live');
    expect(await html('cancelled')).toContain('Authorization cancelled.');
  });

  it('sends a visitor to sign in, and brings them back to settings', async () => {
    fixture.actor.mockResolvedValue(null);
    await expect(page()).rejects.toThrow('Redirect to /auth/sign-in?next=%2Fprojects%2Ffixture%2Fsettings');
    expect(fixture.app.getProjectRepositoryConnection).not.toHaveBeenCalled();
  });

  it('is not there for someone who can change nothing', async () => {
    fixture.app.capabilitiesFor.mockResolvedValue(new Set());
    fixture.app.canEditProjectIdentity.mockResolvedValue(false);
    await expect(page()).rejects.toThrow('Not found');
    expect(fixture.app.getProjectRepositoryConnection).not.toHaveBeenCalled();
  });

  it('answers a project you cannot open like a missing one', async () => {
    for (const code of ['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'] as const) {
      fixture.app.getPublicProject.mockRejectedValueOnce(new DomainError(code, 'Secret name'));
      await expect(page()).rejects.toThrow('Not found');
    }
    expect(fixture.app.capabilitiesFor).not.toHaveBeenCalled();
  });
});
