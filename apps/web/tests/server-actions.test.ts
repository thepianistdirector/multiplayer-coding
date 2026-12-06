import React from 'react';
import InboxPage from '../app/app/inbox/page';
import { InboxTriage } from '../components/tanduna/InboxTriage';
import type { InboxActionState } from '../lib/inbox-triage';
import { DomainError } from '@multiplayer/domain';
import { DEMO_PASSWORD, seedApp, type MultiplayerApp } from '@multiplayer/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SESSION_COOKIE } from '../lib/session';
import { cancelRun, startSim } from '../app/p/[projectSlug]/runs/[runId]/actions';

const state = vi.hoisted(() => ({
  token: null as string | null,
  app: null as unknown,
  save: vi.fn(async () => {}),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'mp_session' && state.token ? { name, value: state.token } : undefined,
  }),
}));

vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: state.save,
}));

async function thrown(fn: () => Promise<unknown>): Promise<{ error: unknown; digest: string }> {
  try {
    await fn();
    return { error: null, digest: '' };
  } catch (error) {
    return { error, digest: String((error as { digest?: string }).digest ?? '') };
  }
}

function runForm(slug: string, runId: string): FormData {
  const form = new FormData();
  form.set('slug', slug);
  form.set('runId', runId);
  return form;
}

async function createRun(
  app: MultiplayerApp,
  actorId: string,
  accepterId: string,
  projectSlug: string,
  existingTaskId?: string,
) {
  const project = app.db.projects.find((item) => item.slug === projectSlug)!;
  const task = existingTaskId
    ? app.db.tasks.find((item) => item.id === existingTaskId)!
    : await app.createTask(actorId, project.id, {
        title: 'Guarded task',
        goal: 'Guarded task',
        body: 'body',
        acceptanceCriteria: ['tests pass'],
        repositoryId: null,
        baseSha: null,
        allowedPaths: ['src/**'],
        prohibitedPaths: ['.env'],
        requiredCommands: ['pnpm test'],
        networkPolicy: 'none',
        secretScope: [],
        maxExecutionPermissions: ['workspace-write'],
        expectedArtifactType: 'pull_request',
      });
  const runner = await app.pairRunner(actorId, {
    name: 'Test runner',
    ownership: 'PERSONAL',
    publicKey: `pk-${actorId}`,
  });
  const pledge = await app.offerPledge(actorId, {
    taskId: task.id,
    runnerId: runner.id,
    adapter: 'simulated',
    capabilityLabel: 'codex-sim',
    maxDurationMs: 3600_000,
    maxAttempts: 1,
    autoStart: false,
    workspaceWrite: true,
    networkPolicy: 'none',
    signature: 'sig',
  });
  const accepted = await app.acceptPledge(accepterId, pledge.id);
  return accepted.run;
}

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.clearAllMocks();
  state.token = null;
  state.app = null;
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('startSim without a session redirects to sign-in and does not mutate the run', async () => {
  const app = await seedApp();
  const neon = app.db.projects.find((item) => item.slug === 'neon-colony')!;
  await app.joinCommunity('usr_alice', neon.id);
  await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const flora = tasks.find((task) => task.title.toLowerCase().includes('flora'));
  const run = await createRun(app, 'usr_alice', 'usr_bob', 'neon-colony', flora?.id);
  const statusBefore = app.db.runs.find((item) => item.id === run.id)!.status;
  state.app = app;
  state.token = null;

  const { digest } = await thrown(() => startSim(runForm('neon-colony', run.id)));
  expect(digest).toContain('NEXT_REDIRECT');
  expect(digest).toContain('/auth/sign-in');
  expect(app.db.runs.find((item) => item.id === run.id)!.status).toBe(statusBefore);
});

test('outsider startSim on a private project run is a generic 404 and does not mutate', async () => {
  const app = await seedApp();
  const run = await createRun(app, 'usr_founder', 'usr_founder', 'project-aster');
  const statusBefore = app.db.runs.find((item) => item.id === run.id)!.status;
  state.app = app;
  state.token = (await app.signIn('alice@local.test', DEMO_PASSWORD)).token;

  const { error, digest } = await thrown(() => startSim(runForm('project-aster', run.id)));
  expect(error).not.toBeInstanceOf(DomainError);
  expect(digest).toMatch(/NEXT_NOT_FOUND|404/);
  expect(app.db.runs.find((item) => item.id === run.id)!.status).toBe(statusBefore);
});

test('outsider cancelRun on a private project collapses to 404, never PRIVATE_PROJECT/FORBIDDEN', async () => {
  const app = await seedApp();
  const run = await createRun(app, 'usr_founder', 'usr_founder', 'project-aster');
  state.app = app;
  state.token = (await app.signIn('alice@local.test', DEMO_PASSWORD)).token;

  const { error, digest } = await thrown(() => cancelRun(runForm('project-aster', run.id)));
  expect(error).not.toBeInstanceOf(DomainError);
  expect(digest).toMatch(/NEXT_NOT_FOUND|404/);
  expect(app.db.runs.find((item) => item.id === run.id)!.status).not.toBe('CANCELLED');
});

test('member with capability can cancel through the action', async () => {
  const app = await seedApp();
  const neon = app.db.projects.find((item) => item.slug === 'neon-colony')!;
  await app.joinCommunity('usr_alice', neon.id);
  await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const flora = tasks.find((task) => task.title.toLowerCase().includes('flora'));
  const run = await createRun(app, 'usr_alice', 'usr_bob', 'neon-colony', flora?.id);
  state.app = app;
  state.token = (await app.signIn('bob@local.test', DEMO_PASSWORD)).token;

  await cancelRun(runForm('neon-colony', run.id));
  await cancelRun(runForm('neon-colony', run.id));
  expect(app.db.runs.find((item) => item.id === run.id)!.status).toBe('CANCELLED');
});

type InboxAction = (previous: InboxActionState, data: FormData) => Promise<InboxActionState>;
function findInboxAction(node: React.ReactNode): InboxAction | null {
  if (!React.isValidElement<{ children?: React.ReactNode; action?: InboxAction }>(node)) return null;
  if (node.type === InboxTriage) return node.props.action ?? null;
  for (const child of React.Children.toArray(node.props.children)) {
    const found = findInboxAction(child);
    if (found) return found;
  }
  return null;
}
async function inboxAction(app: MultiplayerApp): Promise<InboxAction> {
  state.app = app;
  state.token = (await app.signIn('alice@local.test', DEMO_PASSWORD)).token;
  const page = await InboxPage({ searchParams: Promise.resolve({}) });
  const action = findInboxAction(page);
  expect(action).toBeTypeOf('function');
  return action!;
}
function notificationForm(id: string): FormData {
  const data = new FormData();
  data.set('intent', 'read'); data.set('notificationId', id); data.set('read', 'true');
  return data;
}

test('Inbox action returns nonenumerating recoverable state for another user notification and a missing one', async () => {
  const app = await seedApp();
  app.db.notifications.push({ id: 'private-notification', userId: 'usr_bob', title: 'Private project title', body: 'Private discussion text', read: false, createdAt: 1 });
  const before = structuredClone(app.db.notifications);
  const action = await inboxAction(app);
  const denied = await action({ status: 'idle' }, notificationForm('private-notification'));
  const missing = await action({ status: 'idle' }, notificationForm('missing-notification'));
  expect(denied).toMatchObject({ status: 'rejected', reason: 'server', intent: { kind: 'read', notificationId: 'private-notification', read: true } });
  expect(missing).toMatchObject({ status: 'rejected', reason: 'server' });
  if (denied.status !== 'rejected' || missing.status !== 'rejected') throw new Error('Expected recoverable denial');
  expect(denied.message).toBe(missing.message);
  expect(JSON.stringify(denied)).not.toMatch(/Private project title|Private discussion text|usr_bob|NOT_FOUND|FORBIDDEN/);
  expect(app.db.notifications).toEqual(before);
  expect(state.save).not.toHaveBeenCalled();
});

test('Inbox action rechecks sign-in after render and never mutates when the session is gone', async () => {
  const app = await seedApp();
  const action = await inboxAction(app);
  const mutation = vi.spyOn(app, 'markNotificationRead');
  state.token = null;
  const { digest } = await thrown(() => action({ status: 'idle' }, notificationForm('any-notification')));
  expect(digest).toContain('NEXT_REDIRECT');
  expect(digest).toContain('/auth/sign-in');
  expect(mutation).not.toHaveBeenCalled();
  expect(state.save).not.toHaveBeenCalled();
});

test('Inbox action preserves retry intent and hides unexpected server details without saved success', async () => {
  const app = await seedApp();
  const action = await inboxAction(app);
  vi.spyOn(app, 'markNotificationRead').mockRejectedValue(new Error('internal private account detail'));
  const result = await action({ status: 'idle' }, notificationForm('selected-notification'));
  expect(result).toMatchObject({ status: 'rejected', reason: 'server', intent: { kind: 'read', notificationId: 'selected-notification', read: true } });
  expect(JSON.stringify(result)).not.toContain('internal private account detail');
  expect(state.save).not.toHaveBeenCalled();
});
