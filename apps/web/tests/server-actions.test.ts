import React from 'react';
import InboxPage from '../app/app/inbox/page';
import { InboxTriage } from '../components/tanduna/InboxTriage';
import type { InboxActionState } from '../lib/inbox-triage';
import { DEMO_PASSWORD } from '@multiplayer/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createSeededTestApp, insertTestRow, testQuery, type TestApp } from '../../../packages/server/tests/helpers/test-app';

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

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.clearAllMocks();
  state.token = null;
  state.app = null;
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
async function inboxAction(app: TestApp): Promise<InboxAction> {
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
  const app = await createSeededTestApp();
  await insertTestRow('notifications', { id: 'private-notification', userId: 'usr_bob', title: 'Private project title', body: 'Private discussion text', read: false, createdAt: 1 });
  const saved = () => testQuery('SELECT * FROM notifications ORDER BY id');
  const before = await saved();
  const action = await inboxAction(app);
  const denied = await action({ status: 'idle' }, notificationForm('private-notification'));
  const missing = await action({ status: 'idle' }, notificationForm('missing-notification'));
  expect(denied).toMatchObject({ status: 'rejected', reason: 'server', intent: { kind: 'read', notificationId: 'private-notification', read: true } });
  expect(missing).toMatchObject({ status: 'rejected', reason: 'server' });
  if (denied.status !== 'rejected' || missing.status !== 'rejected') throw new Error('Expected recoverable denial');
  expect(denied.message).toBe(missing.message);
  expect(JSON.stringify(denied)).not.toMatch(/Private project title|Private discussion text|usr_bob|NOT_FOUND|FORBIDDEN/);
  expect(await saved()).toEqual(before);
  expect(state.save).not.toHaveBeenCalled();
});

test('Inbox action rechecks sign-in after render and never mutates when the session is gone', async () => {
  const app = await createSeededTestApp();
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
  const app = await createSeededTestApp();
  const action = await inboxAction(app);
  vi.spyOn(app, 'markNotificationRead').mockRejectedValue(new Error('internal private account detail'));
  const result = await action({ status: 'idle' }, notificationForm('selected-notification'));
  expect(result).toMatchObject({ status: 'rejected', reason: 'server', intent: { kind: 'read', notificationId: 'selected-notification', read: true } });
  expect(JSON.stringify(result)).not.toContain('internal private account detail');
  expect(state.save).not.toHaveBeenCalled();
});
