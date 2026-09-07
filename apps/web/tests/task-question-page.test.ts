import { it, expect, vi } from 'vitest';
import * as React from 'react';
import { MultiplayerApp } from '@multiplayer/server';
vi.stubGlobal('React', React);
const mock = vi.hoisted(() => ({ app: vi.fn(), actor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: mock.app }));
vi.mock('../lib/actor', () => ({ currentActor: mock.actor }));

it('starts the independent task summary before waiting for question rows', async () => {
  const { default: TaskPage } = await import('../app/p/[projectSlug]/tasks/[taskId]/page');
  const app = new MultiplayerApp();
  const actor = await app.createSeedUser({
    id: 'owner',
    username: 'owner',
    email: 'owner@fixture.invalid',
    displayName: 'Owner',
    password: 'password123',
  });
  const p = await app.createSeedProject('owner', {
    slug: 'question-flow',
    name: 'Question flow',
    tagline: 'Fixture',
    descriptionMarkdown: 'Fixture',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  const t = await app.createTask('owner', p.id, {
    title: 'Task',
    goal: 'Goal',
    body: 'Body',
    acceptanceCriteria: ['Check'],
    repositoryId: null,
    baseSha: null,
    allowedPaths: [],
    prohibitedPaths: [],
    requiredCommands: [],
    networkPolicy: 'none',
    secretScope: [],
    maxExecutionPermissions: [],
    expectedArtifactType: null,
  });
  mock.app.mockResolvedValue(app);
  mock.actor.mockResolvedValue(actor);
  let release!: () => void, started!: () => void;
  const held = new Promise<void>((resolve) => {
      release = resolve;
    }),
    entered = new Promise<void>((resolve) => {
      started = resolve;
    });
  const list = app.listTaskQuestions.bind(app);
  vi.spyOn(app, 'listTaskQuestions').mockImplementation(async (...args) => {
    started();
    await held;
    return list(...args);
  });
  const summary = vi.spyOn(app, 'getScopedTaskView');
  const pending = TaskPage({
    params: Promise.resolve({ projectSlug: p.slug, taskId: t.id }),
    searchParams: Promise.resolve({}),
  });
  await entered;
  await new Promise((resolve) => setImmediate(resolve));
  const startedWhileQuestionsHeld = summary.mock.calls.length;
  release();
  await pending;
  console.info(
    JSON.stringify({
      startedWhileQuestionsHeld,
      finalSummaryCalls: summary.mock.calls.length,
      scope: p.slug,
      held: 'question list only',
    }),
  );
  expect(startedWhileQuestionsHeld).toBe(1);
});
