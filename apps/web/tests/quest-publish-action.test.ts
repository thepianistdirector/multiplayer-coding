import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { createQuestAction } from '../app/projects/[projectSlug]/quests/(work)/new/actions';
import { publishAction } from '../app/projects/[projectSlug]/quests/[taskId]/actions';
import { TaskCreateForm } from '../components/tanduna/TaskCreateForm';
import { taskPublicationFrozen } from '../lib/task-publication-web';

const app = vi.hoisted(() => ({
  getPublicProject: vi.fn(),
  getProjectRepositoryConnection: vi.fn(),
  createTask: vi.fn(),
  publishQuest: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'usr_maintainer' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => app, saveApp: async () => {} }));
const board = vi.hoisted(() => ({ clearPublicReadCache: vi.fn() }));
vi.mock('../lib/public-read-cache', () => board);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw Object.assign(new Error(path), { digest: 'NEXT_REDIRECT' });
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

function form(intent: string) {
  const data = new FormData();
  const values = { slug: 'atlas', title: 'Add export', goal: 'Export works.', body: 'Add it.', acceptanceCriteria: 'It exports', intent };
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

describe('creating a quest', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  beforeEach(() => {
    Object.values(app).forEach((mock) => mock.mockReset());
    board.clearPublicReadCache.mockReset();
    app.getPublicProject.mockResolvedValue({ id: 'prj_atlas', slug: 'atlas' });
    app.getProjectRepositoryConnection.mockResolvedValue(null);
    app.createTask.mockResolvedValue({ id: 'tsk_new' });
  });

  const saved = () => app.createTask.mock.calls.map((call) => call[3]);

  it('creates, sizes and publishes it in one write', async () => {
    const data = form('publish');
    data.set('sizeClass', 'S');
    await expect(createQuestAction({ status: 'idle' }, data)).rejects.toThrow('/projects/atlas/quests/tsk_new?notice=published');
    expect(saved()).toEqual([{ sizeClass: 'S', publish: true }]);
    // The board is cached for 30 seconds; the maintainer must see their quest on it right away.
    expect(board.clearPublicReadCache).toHaveBeenCalled();
  });

  it('keeps it a draft, size M, when saved as a draft with no size picked', async () => {
    await expect(createQuestAction({ status: 'idle' }, form('draft'))).rejects.toThrow('/projects/atlas/quests/tsk_new');
    expect(saved()).toEqual([{ sizeClass: 'M', publish: false }]);
    expect(board.clearPublicReadCache).not.toHaveBeenCalled();
  });

  const noRepository = () => new DomainError('INVALID_STATE', 'Connect a GitHub repository to this project before publishing.', { reason: 'repository-missing' });
  const wrongRepository = () => new DomainError('INVALID_INPUT', 'This quest names another repository.', { reason: 'repository-mismatch', argument: 'fields.repositoryId', nextTool: 'tanduna.projects.get' });

  it('keeps what the maintainer typed and says why when publication is refused for want of a repository', async () => {
    app.createTask.mockRejectedValue(noRepository());
    const state = await createQuestAction({ status: 'idle' }, form('publish'));
    expect(state).toMatchObject({ status: 'rejected', values: { title: 'Add export', goal: 'Export works.' }, message: 'Connect a GitHub repository to this project before publishing.' });
    expect(board.clearPublicReadCache).not.toHaveBeenCalled();
  });

  it('offers only Save draft, with the way to connect, when no repository is connected', () => {
    const html = renderToStaticMarkup(createElement(TaskCreateForm, { action: createQuestAction, slug: 'atlas', repository: null }));
    expect(html).not.toContain('value="publish"');
    expect(html).toMatch(/<button[^>]*value="draft" name="intent">Save draft<\/button>/);
    expect(html).toContain('href="/projects/atlas/settings"');
    expect(html).toMatch(/Connect a GitHub repository/);
  });

  it('sends a refused draft-to-live publication back to the quest with the reason', async () => {
    const data = new FormData();
    data.set('slug', 'atlas');
    data.set('taskId', 'tsk_draft');
    app.publishQuest.mockRejectedValue(noRepository());
    await expect(publishAction(data)).rejects.toThrow('/projects/atlas/quests/tsk_draft?notice=repository-missing');
    app.publishQuest.mockRejectedValue(wrongRepository());
    await expect(publishAction(data)).rejects.toThrow('/projects/atlas/quests/tsk_draft?notice=repository-mismatch');
    expect(board.clearPublicReadCache).not.toHaveBeenCalled();
    // Each reason is a notice the quest page can show. Loaded here: the module builds JSX as it loads.
    const { QuestNotice } = await import('../components/tanduna/QuestControls');
    for (const notice of ['repository-missing', 'repository-mismatch']) {
      expect(renderToStaticMarkup(createElement(QuestNotice, { notice }))).toMatch(/not published/i);
    }
  });

  it('keeps a quest published in one step editable until someone claims it', () => {
    const published = { state: 'PUBLISHED', publicationId: null, reviewStatus: null, reviewEvidenceKind: null, snapshotHash: null, roadmapPosition: null, dependsOnTaskIds: [] } as const;
    expect(taskPublicationFrozen({ ...published, dependsOnTaskIds: [] })).toBe(false);
    expect(taskPublicationFrozen({ ...published, dependsOnTaskIds: [] }, true)).toBe(true);
    // A quest published inside a reviewed plan stays frozen, claimed or not.
    expect(taskPublicationFrozen({ ...published, publicationId: 'publication-1', dependsOnTaskIds: [] })).toBe(true);
  });

  it('offers Publish first, then Save draft, with no mention of polls or review', () => {
    const html = renderToStaticMarkup(createElement(TaskCreateForm, { action: createQuestAction, slug: 'atlas', repository: 'acme/atlas' }));
    expect(html).toMatch(/<button[^>]*value="publish" name="intent">Publish quest<\/button>/);
    expect(html).toMatch(/<button[^>]*value="draft" name="intent">Save draft<\/button>/);
    expect(html.indexOf('Publish quest')).toBeLessThan(html.indexOf('Save draft'));
    expect(html).not.toMatch(/poll|plan review/i);
    // Three sizes, M picked unless the maintainer says otherwise.
    expect(html.match(/name="sizeClass"/g)).toHaveLength(3);
    expect(html).toContain('id="quest-size-help"');
    expect(html).toContain('Going over this budget adds a warning');
    expect(html).not.toContain('The most lines a pull request may change.');
    expect(html).toContain('aria-describedby="quest-size-help"');
    expect(html).toContain('id="task-create-sizeClass"');
    expect(html).toContain('Size M · 600 lines');
    expect(html).toMatch(/<input[^>]*name="sizeClass"[^>]*checked=""[^>]*value="M"|<input[^>]*name="sizeClass"[^>]*value="M"[^>]*checked=""/);
  });
});
