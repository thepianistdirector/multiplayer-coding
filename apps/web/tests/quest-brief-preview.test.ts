import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, expect, test, vi } from 'vitest';

import { QuestBriefPreview } from '../components/tanduna/QuestBriefPreview';
import { TaskCreateForm } from '../components/tanduna/TaskCreateForm';
import { questFromIssue } from '../lib/issue-quest';
import { emptyTaskCreateValues, taskCreateBrief, validateTaskCreateValues, type TaskCreateState, type TaskCreateValues } from '../lib/task-create-form';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

beforeAll(() => vi.stubGlobal('React', React));

const FIELDS = [
  { field: 'title', label: 'Title' }, { field: 'goal', label: 'Goal' }, { field: 'body', label: 'Work instructions' },
  { field: 'acceptanceCriteria', label: 'Acceptance criteria' },
  { field: 'allowedPaths', label: 'Allowed paths', optional: true },
  { field: 'prohibitedPaths', label: 'Excluded paths', optional: true },
  { field: 'requiredCommands', label: 'Proof commands', optional: true },
] as const;

const entered: TaskCreateValues = {
  title: '  Add <export>  ', goal: '  Exports keep\n  their indentation.  ',
  body: '## Work\r\n\r\n  Keep `this` & <b>that</b>.\n', acceptanceCriteria: 'First result\r\n\r\n  Second <result>  \n',
  allowedPaths: ' src/**\r\ndocs/a-very/long/path/that/keeps/going/and/going/and/going/and/going/without/a/break.md\n\n',
  prohibitedPaths: 'generated/**', requiredCommands: 'pnpm test\n pnpm typecheck && echo "<done>" ', sizeClass: 'S',
};

const escaped = (text: string) => renderToStaticMarkup(createElement('i', null, text)).slice(3, -4);
const preview = (values: TaskCreateValues, repository: string | null = 'octo/parser') =>
  renderToStaticMarkup(createElement(QuestBriefPreview, { values, slug: 'atlas', repository, fields: FIELDS }));
const section = (html: string, field: string) => html.split(`id="quest-brief-${field}"`)[1]!.split('</section>')[0]!;

test('the preview reads entries exactly as submission does, size and budget included', () => {
  const submitted = validateTaskCreateValues(entered);
  if (!submitted.ok) throw new Error('Expected valid input');
  const brief = taskCreateBrief(entered);
  for (const field of ['title', 'goal', 'body', 'acceptanceCriteria', 'allowedPaths', 'prohibitedPaths', 'requiredCommands'] as const) {
    expect(brief[field], field).toEqual(submitted.fields[field]);
  }
  expect(brief).toMatchObject({ title: 'Add <export>', goal: entered.goal, body: entered.body, sizeClass: 'S', budget: 300 });
  // The action falls back to the default size; an unfinished form never throws.
  expect(taskCreateBrief(emptyTaskCreateValues())).toMatchObject({ title: '', acceptanceCriteria: [], requiredCommands: [], sizeClass: 'M', budget: 600 });
});

test('every entered value is shown once, as text, with its whitespace', () => {
  const html = preview(entered);
  const brief = taskCreateBrief(entered);
  expect(html).not.toMatch(/<b>|<export>|<result>|<done>/);
  expect(section(html, 'title')).toContain(escaped('Add <export>'));
  expect(section(html, 'goal')).toContain(escaped(entered.goal));
  expect(section(html, 'body')).toContain(escaped(entered.body));
  for (const field of ['acceptanceCriteria', 'allowedPaths', 'prohibitedPaths', 'requiredCommands'] as const) {
    const items = [...section(html, field).matchAll(/<li>(?:<code>)?([^<]*)(?:<\/code>)?<\/li>/g)].map((match) => match[1]);
    expect(items, field).toEqual(brief[field].map(escaped));
  }
  expect(section(html, 'acceptanceCriteria')).toContain('<ol');
  expect(section(html, 'sizeClass')).toContain('300 changed lines (size S)');
  expect(section(html, 'repository')).toContain('octo/parser');
  expect(html).not.toContain('/projects/atlas/settings');
  // A native disclosure, closed until asked for, that every field can be reached back from.
  expect(html).toMatch(/^<details(?![^>]*\bopen\b)[^>]*><summary/);
  for (const { field } of FIELDS) expect(section(html, field)).toContain(`href="#task-create-${field}"`);
  // Nothing exists yet, so nothing claims to.
  expect(html).not.toMatch(/tsk_|Quest ID|Claimed|revision/i);
});

test('missing required fields and empty optional ones are told apart', () => {
  const html = preview({ ...emptyTaskCreateValues(), goal: ' \n ' }, null);
  for (const field of ['title', 'goal', 'body', 'acceptanceCriteria']) expect(section(html, field), field).toMatch(/Missing\. Required/);
  for (const field of ['allowedPaths', 'prohibitedPaths', 'requiredCommands']) {
    expect(section(html, field), field).toMatch(/None entered\. Optional/);
    expect(section(html, field), field).not.toMatch(/Missing/);
  }
  expect(section(html, 'sizeClass')).toContain('600 changed lines (size M)');
  // The existing setup action, and no publication promised without a repository.
  expect(section(html, 'repository')).toMatch(/No repository is connected/);
  expect(section(html, 'repository')).toMatch(/<a[^>]*href="\/projects\/atlas\/settings"[^>]*>Connect a GitHub repository<\/a>/);
});

test('the form carries the preview beside its compact summary, for a quest begun from an issue too', () => {
  const issue = { number: 7, title: 'Empty files crash the parser', body: 'Steps:\r\n1. Open an <empty> file.', url: 'https://github.com/octo/parser/issues/7' };
  const html = renderToStaticMarkup(createElement(TaskCreateForm, { action: async (state: TaskCreateState) => state, slug: 'parser', repository: 'octo/parser', initial: questFromIssue(issue) }));
  const summary = html.split('aria-labelledby="quest-summary-title"')[1]!.split('</aside>')[0]!;
  expect(summary).toContain('2 of 4 required fields filled');
  expect(summary).toContain('href="#task-create-goal"');
  expect(summary).not.toContain('Open an &lt;empty&gt; file.');
  const shown = html.split('data-testid="quest-brief-preview"')[1]!.split('</details>')[0]!;
  expect(section(shown, 'title')).toContain('Empty files crash the parser');
  expect(section(shown, 'body')).toContain(escaped('Steps:\n1. Open an <empty> file.\n\nFrom GitHub issue #7: https://github.com/octo/parser/issues/7'));
  expect(section(shown, 'goal')).toMatch(/Missing\. Required/);
  expect(section(shown, 'acceptanceCriteria')).toMatch(/Missing\. Required/);
  expect(section(shown, 'repository')).toContain('octo/parser');
});

test('the saved brief says what the preview said', async () => {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'usr_previewer', email: 'previewer@local.test', username: 'previewer', displayName: 'Previewer', password: 'fixture-password' });
  const project = await app.createSeedProject('usr_previewer', { slug: 'preview-atlas', name: 'Preview atlas', tagline: 'Preview', descriptionMarkdown: '', kind: 'OPEN_SOURCE', visibility: 'PUBLIC' });
  for (const values of [entered, { ...entered, allowedPaths: '', prohibitedPaths: ' \n', requiredCommands: '', sizeClass: '' }]) {
    const brief = taskCreateBrief(values);
    const submitted = validateTaskCreateValues(values);
    if (!submitted.ok) throw new Error('Expected valid input');
    const task = await app.createTask('usr_previewer', project.id, submitted.fields, { sizeClass: brief.sizeClass, publish: false });
    const { markdown } = await app.getTaskWorkBrief(project.slug, task.id, 'usr_previewer');
    const saved = (heading: string) => markdown.split(`## ${heading}\n\n`)[1]!.split('\n\n## ')[0]!;
    const block = (items: string[], language: string) => (items.length ? `\`\`\`${language}\n${items.join('\n')}\n\`\`\`` : 'None saved.');
    expect(markdown).toContain(`\`\`\`text\n${brief.title}\n\`\`\``);
    expect(saved('Allowed work paths')).toBe(block(brief.allowedPaths, 'text'));
    expect(saved('Excluded work paths')).toBe(block(brief.prohibitedPaths, 'text'));
    expect(saved('Proof commands')).toBe(block(brief.requiredCommands, 'sh'));
    expect(saved('Size budget')).toContain(`${brief.budget} changed lines (size ${brief.sizeClass})`);
    expect(saved('Objective')).toBe(`\`\`\`markdown\n${brief.goal}\n\`\`\``);
    expect(saved('Work instructions')).toBe(`\`\`\`markdown\n${brief.body}\n\`\`\``);
    expect(saved('Acceptance criteria')).toBe(brief.acceptanceCriteria.map((item, index) => `**${index + 1}.**\n\n\`\`\`markdown\n${item}\n\`\`\``).join('\n\n'));
    // The preview shows those same values and, for an empty optional field, says so.
    const html = preview(values);
    for (const item of [...brief.allowedPaths, ...brief.prohibitedPaths, ...brief.requiredCommands]) expect(html).toContain(`<li><code>${escaped(item)}</code></li>`);
    expect(section(html, 'sizeClass')).toContain(`${brief.budget} changed lines (size ${brief.sizeClass})`);
  }
});
