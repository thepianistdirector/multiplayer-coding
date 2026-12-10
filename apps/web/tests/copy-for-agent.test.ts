import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@multiplayer/server';
import { PublicTaskBrief, type SavedTask } from '../components/tanduna/PublicTaskBrief';
import { copyBrief } from '../lib/copy-brief';

const fields = { title: 'T', goal: 'G', body: 'B', acceptanceCriteria: ['A'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request' };
const project = { id: 'project-1', name: 'Project', slug: 'project', license: null } as unknown as Project;
const open = { id: 'task-1', title: 'T', revision: 1, status: 'READY', fields, modelRequirement: null, claim: null, supersession: null } as unknown as SavedTask;
const replaced = { ...open, supersession: { replacementProposalId: 'p', replacementPlanTitle: 'Next', reason: 'Replaced.', createdBy: 'm', createdAt: 1 } } as unknown as SavedTask;

describe('Copy for my agent', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());

  const buttons = (task: SavedTask) =>
    renderToStaticMarkup(createElement(PublicTaskBrief, { project, task })).match(/<button[^>]*>Copy for my agent<\/button>/g) ?? [];

  it('is offered once on an open quest, and not on one that is done, cancelled or replaced', () => {
    expect(buttons(open)).toHaveLength(1);
    expect(buttons({ ...open, status: 'DONE' })).toHaveLength(0);
    expect(buttons({ ...open, status: 'CANCELLED' })).toHaveLength(0);
    expect(buttons(replaced)).toHaveLength(0);
  });

  it('does not tell the reader of a finished quest to copy it', () => {
    const page = (task: SavedTask) => renderToStaticMarkup(createElement(PublicTaskBrief, { project, task }));
    expect(page(open)).toContain('Copy the brief into your coding agent');
    expect(page({ ...open, status: 'DONE' })).not.toContain('Copy the brief');
  });

  it('copies the saved brief', async () => {
    const writeText = vi.fn(async () => {});
    const read = vi.fn(async () => new Response('# Quest work brief'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.stubGlobal('fetch', read);
    await expect(copyBrief('/projects/project/quests/task-1/brief')).resolves.toBeUndefined();
    expect(read).toHaveBeenCalledWith('/projects/project/quests/task-1/brief', expect.anything());
    expect(writeText).toHaveBeenCalledWith('# Quest work brief');
  });

  it('fails when the browser refuses the clipboard, so the page can point to the download', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); } } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('# Quest work brief')));
    await expect(copyBrief('/brief')).rejects.toThrow('denied');
  });

  it('fails rather than copy an error page', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not found', { status: 404 })));
    await expect(copyBrief('/brief')).rejects.toThrow();
    expect(writeText).not.toHaveBeenCalled();
  });
});
