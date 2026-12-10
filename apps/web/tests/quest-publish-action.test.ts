import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuestAction } from '../app/p/[projectSlug]/tasks/new/actions';
import { TaskCreateForm } from '../components/tanduna/TaskCreateForm';
import { taskPublicationFrozen } from '../lib/task-publication-web';

const app = vi.hoisted(() => ({
  getPublicProject: vi.fn(),
  getProjectRepositoryConnection: vi.fn(),
  createTask: vi.fn(),
  publishQuest: vi.fn(),
  setQuestGauntletSettings: vi.fn(),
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

  it('publishes it in the same step', async () => {
    await expect(createQuestAction({ status: 'idle' }, form('publish'))).rejects.toThrow('/p/atlas/tasks/tsk_new?notice=published');
    expect(app.publishQuest).toHaveBeenCalledWith('usr_maintainer', 'tsk_new');
    // The board is cached for 30 seconds; the maintainer must see their quest on it right away.
    expect(board.clearPublicReadCache).toHaveBeenCalled();
  });

  it('saves the size picked in the form before the quest goes on the board', async () => {
    const data = form('publish');
    data.set('sizeClass', 'S');
    await expect(createQuestAction({ status: 'idle' }, data)).rejects.toThrow('notice=published');
    expect(app.setQuestGauntletSettings).toHaveBeenCalledWith('usr_maintainer', 'atlas', 'tsk_new', {
      sizeClass: 'S',
      maxChangedLines: null,
      budgetReason: null,
    });
    expect(app.setQuestGauntletSettings.mock.invocationCallOrder[0]).toBeLessThan(app.publishQuest.mock.invocationCallOrder[0]!);
  });

  it('keeps it a draft when saved as a draft', async () => {
    await expect(createQuestAction({ status: 'idle' }, form('draft'))).rejects.toThrow('/p/atlas/tasks/tsk_new');
    expect(app.publishQuest).not.toHaveBeenCalled();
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
    expect(html).toMatch(/<input[^>]*name="sizeClass"[^>]*checked=""[^>]*value="M"|<input[^>]*name="sizeClass"[^>]*value="M"[^>]*checked=""/);
  });
});
