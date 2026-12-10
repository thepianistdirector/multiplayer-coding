import { expect, test } from 'vitest';

import { guardFormAction } from '../lib/conversation-form';
import {
  emptyTaskCreateValues, readTaskCreateValues, taskCreateUncertain, validateTaskCreateValues,
  type TaskCreateState,
} from '../lib/task-create-form';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

const values = {
  ...emptyTaskCreateValues(), title: '  Add export  ', goal: 'Keep the saved task usable.',
  body: '## Work\n\n  Preserve this Markdown.', acceptanceCriteria: 'Includes the task title\r\n\r\n  Includes all saved criteria  \n',
};

test('task creation requires a title, goal, instructions and at least one criterion', () => {
  const result = validateTaskCreateValues({ ...emptyTaskCreateValues(), acceptanceCriteria: ' \r\n ' });
  expect(result).toMatchObject({ ok: false, errors: [
    { field: 'title' }, { field: 'goal' }, { field: 'body' }, { field: 'acceptanceCriteria' },
  ] });
});

test('task creation saves entered criteria and optional scope without inventing missing work details', () => {
  const result = validateTaskCreateValues(values);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Expected valid input');
  expect(result.fields).toMatchObject({
    title: 'Add export', body: values.body,
    acceptanceCriteria: ['Includes the task title', 'Includes all saved criteria'],
    repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [],
  });
  // The project's connected repository, read on the server, is what the Gauntlet matches pull requests against.
  const linked = validateTaskCreateValues(values, 'repo_conn_1');
  expect(linked.ok && linked.fields.repositoryId).toBe('repo_conn_1');
  const scoped = validateTaskCreateValues({ ...values, allowedPaths: 'src/**\r\ndocs/**', prohibitedPaths: 'generated/**', requiredCommands: 'pnpm test\n pnpm typecheck ' });
  expect(scoped.ok && scoped.fields.allowedPaths).toEqual(['src/**', 'docs/**']);
  expect(scoped.ok && scoped.fields.prohibitedPaths).toEqual(['generated/**']);
  expect(scoped.ok && scoped.fields.requiredCommands).toEqual(['pnpm test', 'pnpm typecheck']);
});

test('task creation retains submitted text after a connection failure and names the unknown outcome', async () => {
  const data = new FormData();
  for (const [field, value] of Object.entries(values)) data.set(field, value);
  const guarded = guardFormAction<TaskCreateState>(async () => { throw new Error('Connection lost'); }, (_error, form) => taskCreateUncertain(form));
  const result = await guarded({ status: 'idle' }, data);
  expect(result).toMatchObject({ status: 'uncertain', values });
  expect(result.status === 'uncertain' && result.message).toContain('Check the quest list before trying again');
  expect(readTaskCreateValues(data)).toEqual(values);
});

test('task creation rejects oversize input without truncating the draft', () => {
  const oversized = { ...values, title: 'x'.repeat(161) };
  expect(validateTaskCreateValues(oversized)).toMatchObject({ ok: false, errors: [{ field: 'title' }] });
  expect(oversized.title).toHaveLength(161);
});

test('created task and downloaded brief retain the entered acceptance criteria with the existing Ready status', async () => {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'usr_task_author', email: 'task-author@local.test', username: 'task_author', displayName: 'Task author', password: 'fixture-password' });
  const project = await app.createSeedProject('usr_task_author', { slug: 'task-authoring', name: 'Task authoring', tagline: 'Write tasks', descriptionMarkdown: '', kind: 'OPEN_SOURCE', visibility: 'PUBLIC' });
  const result = validateTaskCreateValues(values);
  if (!result.ok) throw new Error('Expected valid input');
  const task = await app.createTask('usr_task_author', project.id, result.fields);
  expect(task.status).toBe('READY');
  const saved = await app.getScopedTask(project.slug, task.id, 'usr_task_author');
  expect(saved.task.fields.acceptanceCriteria).toEqual(result.fields.acceptanceCriteria);
  const brief = await app.getTaskWorkBrief(project.slug, task.id, 'usr_task_author');
  for (const criterion of result.fields.acceptanceCriteria) expect(brief.markdown).toContain(criterion);
  expect(brief.markdown).toContain(values.body);
});
