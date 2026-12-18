import { DomainError } from '@multiplayer/domain';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import NewQuest from '../app/projects/[projectSlug]/quests/(work)/new/page';
import { parseIssueReference, questFromIssue } from '../lib/issue-quest';
import { TASK_CREATE_LIMITS, validateTaskCreateValues } from '../lib/task-create-form';

const state = vi.hoisted(() => ({ app: null as unknown }));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app, saveApp: async () => {} }));
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), usePathname: () => '/projects/parser/quests/new', useRouter: () => ({}) }));

const issue = {
  number: 7, title: 'Empty files crash the parser', body: 'Steps:\r\n1. Open an <empty> file.',
  url: 'https://github.com/octo/parser/issues/7',
};

function fakeApp(overrides: Record<string, unknown> = {}) {
  return {
    getPublicProject: vi.fn(async () => ({ id: 'prj_1', slug: 'parser', name: 'Parser' })),
    capabilitiesFor: vi.fn(async () => new Set(['task.create'])),
    getProjectRepositoryConnection: vi.fn(async () => ({ id: 'repo_1', fullName: 'octo/parser', visibility: 'PUBLIC' })),
    listRepositoryIssues: vi.fn(async () => [issue]),
    getRepositoryIssue: vi.fn(async () => issue),
    createTask: vi.fn(),
    ...overrides,
  };
}

async function render(app: ReturnType<typeof fakeApp>, search: Record<string, string> = {}) {
  state.app = app;
  return renderToStaticMarkup(await NewQuest({ params: Promise.resolve({ projectSlug: 'parser' }), searchParams: Promise.resolve(search) }));
}

describe('a quest from a GitHub issue', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => { state.app = null; });

  it('offers it beside the blank form without calling GitHub', async () => {
    const app = fakeApp();
    const html = await render(app);
    expect(html).toMatch(/<a[^>]*class="td-btn[^"]*"[^>]*href="\/projects\/parser\/quests\/new\?from=issues"/);
    expect(html).toContain('aria-labelledby="quest-summary-title"');
    expect(html).toContain('0 of 4 required fields filled');
    expect(html).toContain('href="#task-create-acceptanceCriteria"');
    expect(html).toContain('Publish quest');
    expect(app.listRepositoryIssues).not.toHaveBeenCalled();
  });

  it('lists the open issues to pick from', async () => {
    const html = await render(fakeApp(), { from: 'issues' });
    expect(html).toContain('href="/projects/parser/quests/new?issue=7"');
    expect(html).toContain('Empty files crash the parser');
    expect(html).not.toContain('Publish quest');
  });

  it('fills the form with the title, the text and the link, and saves nothing', async () => {
    const app = fakeApp();
    const html = await render(app, { issue: '7' });
    expect(html).toContain('value="Empty files crash the parser"');
    expect(html).toContain('1. Open an &lt;empty&gt; file.');
    expect(html).toContain('From GitHub issue #7: https://github.com/octo/parser/issues/7');
    expect(html).toContain('Nothing is saved yet');
    expect(html).toContain('aria-labelledby="quest-summary-title"');
    const summary = html.split('aria-labelledby="quest-summary-title"')[1]!.split('</aside>')[0]!;
    expect(summary).toContain('Empty files crash the parser');
    expect(summary).toContain('2 of 4 required fields filled');
    expect(summary).not.toContain('Open an &lt;empty&gt; file.');
    expect(html).toContain('Publish quest');
    expect(app.getRepositoryIssue).toHaveBeenCalledExactlyOnceWith('owner', 'parser', 7);
    expect(app.createTask).not.toHaveBeenCalled();
  });

  it('says what went wrong and keeps both ways forward', async () => {
    const failing = fakeApp({ listRepositoryIssues: vi.fn(async () => { throw new DomainError('INVALID_STATE', 'GitHub did not answer. Try again in a moment.'); }) });
    const html = await render(failing, { from: 'issues' });
    expect(html).toContain('GitHub did not answer. Try again in a moment.');
    expect(html).toContain('href="/projects/parser/quests/new"');

    const other = fakeApp();
    const foreign = await render(other, { issue: 'https://github.com/someone/else/issues/7' });
    expect(foreign).toContain('Enter the number or link of an issue in octo/parser.');
    expect(other.getRepositoryIssue).not.toHaveBeenCalled();
  });

  it('is not offered without a public repository', async () => {
    const hidden = await render(fakeApp({ getProjectRepositoryConnection: vi.fn(async () => ({ id: 'repo_1', fullName: 'octo/parser', visibility: 'PRIVATE' })) }), { from: 'issues' });
    expect(hidden).not.toContain('from=issues');
    expect(hidden).toContain('Publish quest');
    // With no repository at all the quest can only be saved as a draft.
    const html = await render(fakeApp({ getProjectRepositoryConnection: vi.fn(async () => null) }), { from: 'issues' });
    expect(html).not.toContain('from=issues');
    expect(html).not.toContain('Publish quest');
    expect(html).toContain('Save draft');
  });

  it.each([
    ['7', 7], ['#7', 7], [' 7 ', 7],
    ['https://github.com/octo/parser/issues/7', 7],
    ['https://github.com/Octo/Parser/issues/7#issuecomment-1', 7],
    ['https://github.com/octo/other/issues/7', null],
    ['https://github.com/octo/parser/pull/7', null],
    ['0', null], ['7a', null], ['', null],
  ])('reads %j as issue %j', (value, expected) => {
    expect(parseIssueReference(value, 'octo/parser')).toBe(expected);
  });

  it('fits a long issue into the form and still keeps the link', () => {
    const values = questFromIssue({ ...issue, title: 'x'.repeat(300), body: 'y'.repeat(70_000) });
    expect(values.title).toHaveLength(TASK_CREATE_LIMITS.title);
    expect(values.body.length).toBeLessThanOrEqual(TASK_CREATE_LIMITS.body);
    expect(values.body.endsWith(`From GitHub issue #7: ${issue.url}`)).toBe(true);
    // The goal and criteria are the maintainer's to write before anything can be saved.
    expect(validateTaskCreateValues(values)).toMatchObject({ ok: false, errors: [{ field: 'goal' }, { field: 'acceptanceCriteria' }] });
  });
});
