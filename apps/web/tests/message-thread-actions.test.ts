import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import {
  postThreadReplyAction,
  readMessageThreadAction,
  setThreadSubscriptionAction,
} from '../app/p/[projectSlug]/threads/[threadId]/actions';

const fake = vi.hoisted(() => ({
  actor: null as { id: string } | null,
  getApp: vi.fn(),
  save: vi.fn(),
  app: { readMessageThread: vi.fn(), postThreadReply: vi.fn(), setThreadSubscription: vi.fn() },
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => fake.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: fake.getApp, saveApp: fake.save }));
const scope = { slug: 'test-thread', threadId: 'msg_root', expectedActorId: 'alice' };
function data(body = '  exact\nreply', nonce = 'web-thread-retry') {
  const result = new FormData();
  result.set('body', body);
  result.set('nonce', nonce);
  return result;
}

describe('thread server action authority and recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fake.actor = { id: 'alice' };
    fake.getApp.mockResolvedValue(fake.app);
    fake.save.mockResolvedValue(undefined);
  });

  it('reads the exact root and reply focus without a write or subscription', async () => {
    const page = { root: { id: 'msg_root' }, replies: [{ id: 'msg_focus' }] };
    fake.app.readMessageThread.mockResolvedValue(page);
    expect(await readMessageThreadAction(scope, { focus: 'msg_focus', limit: 25 })).toEqual({
      status: 'ok',
      value: page,
    });
    expect(fake.app.readMessageThread).toHaveBeenCalledExactlyOnceWith(
      scope.slug,
      scope.threadId,
      'alice',
      { focus: 'msg_focus', limit: 25 },
    );
    expect(fake.save).not.toHaveBeenCalled();
    expect(fake.app.setThreadSubscription).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'bob' }])(
    'rejects an old actor before reading or writing (%j)',
    async (actor) => {
      fake.actor = actor;
      expect(await readMessageThreadAction(scope, {})).toMatchObject({
        status: 'error',
        reload: true,
      });
      expect(await postThreadReplyAction(scope, data())).toMatchObject({ status: 'error' });
      expect(await setThreadSubscriptionAction(scope, true)).toMatchObject({
        status: 'error',
        reload: true,
      });
      expect(fake.getApp).not.toHaveBeenCalled();
    },
  );

  it('permits anonymous reads and rejects anonymous writes even after login', async () => {
    const anonymous = { ...scope, expectedActorId: null };
    fake.actor = null;
    fake.app.readMessageThread.mockResolvedValue({ replies: [] });
    expect(await readMessageThreadAction(anonymous, {})).toMatchObject({ status: 'ok' });
    expect(fake.app.readMessageThread).toHaveBeenCalledWith(scope.slug, scope.threadId, null, {});
    expect(await postThreadReplyAction(anonymous, data())).toMatchObject({ status: 'error' });
    expect(await setThreadSubscriptionAction(anonymous, true)).toMatchObject({ status: 'error' });
    fake.actor = { id: 'alice' };
    expect(await readMessageThreadAction(anonymous, {})).toMatchObject({
      status: 'error',
      reload: true,
    });
    expect(fake.app.postThreadReply).not.toHaveBeenCalled();
  });

  it('uses the bound root and actual actor, preserving body and retry nonce through persistence', async () => {
    const form = data();
    form.set('threadId', 'msg_other');
    form.set('expectedActorId', 'mallory');
    form.set('channelId', 'chn_other');
    fake.app.postThreadReply.mockResolvedValue({ id: 'msg_saved', body: '  exact\nreply' });
    expect(await postThreadReplyAction(scope, form)).toEqual({
      status: 'saved',
      id: 'msg_saved',
      body: '  exact\nreply',
    });
    expect(fake.app.postThreadReply).toHaveBeenCalledExactlyOnceWith(
      'alice',
      scope.slug,
      scope.threadId,
      '  exact\nreply',
      'web-thread-retry',
    );
    expect(fake.save).toHaveBeenCalledExactlyOnceWith(fake.app);
  });

  it('does not confirm a reply when persistence failed and retries the same intent', async () => {
    fake.app.postThreadReply.mockResolvedValue({ id: 'msg_once', body: '  exact\nreply' });
    fake.save.mockRejectedValueOnce(new Error('private provider details'));
    const first = await postThreadReplyAction(scope, data());
    expect(first).toMatchObject({ status: 'error' });
    expect(first).not.toHaveProperty('retryWithNewNonce');
    expect(JSON.stringify(first)).not.toContain('private provider');
    expect(await postThreadReplyAction(scope, data())).toEqual({
      status: 'saved',
      id: 'msg_once',
      body: '  exact\nreply',
    });
    expect(fake.app.postThreadReply.mock.calls[0]).toEqual(fake.app.postThreadReply.mock.calls[1]);
  });

  it('permits a new nonce only for a proven nonce scope collision, not generic contention', async () => {
    fake.app.postThreadReply.mockRejectedValueOnce(
      new DomainError('CONFLICT', 'serialization contention'),
    );
    expect(await postThreadReplyAction(scope, data())).not.toHaveProperty('retryWithNewNonce');
    fake.app.postThreadReply.mockRejectedValueOnce(
      new DomainError('CONFLICT', 'wrong context', { kind: 'THREAD_NONCE_SCOPE' }),
    );
    expect(await postThreadReplyAction(scope, data())).toMatchObject({
      status: 'error',
      retryWithNewNonce: true,
    });
    expect(fake.save).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'] as const)(
    'does not expose a %s target',
    async (code) => {
      const error = new DomainError(code, 'secret project title');
      fake.app.readMessageThread.mockRejectedValue(error);
      fake.app.postThreadReply.mockRejectedValue(error);
      fake.app.setThreadSubscription.mockRejectedValue(error);
      const answers = [
        await readMessageThreadAction(scope, {}),
        await postThreadReplyAction(scope, data()),
        await setThreadSubscriptionAction(scope, false),
      ];
      expect(answers.every((value) => value.status === 'error')).toBe(true);
      expect(JSON.stringify(answers)).not.toContain('secret project');
      expect(fake.save).not.toHaveBeenCalled();
    },
  );

  it('returns the authoritative explicit subscription state only after it is persisted', async () => {
    const summary = {
      rootMessageId: 'msg_root',
      replyCount: 2,
      lastReplyAt: 8,
      viewerSubscribed: false,
    };
    fake.app.setThreadSubscription.mockResolvedValue(summary);
    fake.save.mockRejectedValueOnce(new Error('lost persistence'));
    expect(await setThreadSubscriptionAction(scope, false)).toMatchObject({
      status: 'error',
      reload: false,
    });
    expect(await setThreadSubscriptionAction(scope, false)).toEqual({
      status: 'ok',
      value: summary,
    });
    expect(fake.app.setThreadSubscription.mock.calls).toEqual([
      ['alice', scope.slug, scope.threadId, false],
      ['alice', scope.slug, scope.threadId, false],
    ]);
  });

  it.each([
    null,
    { ...scope, slug: '../secret' },
    { ...scope, threadId: 'msg/a' },
    { ...scope, expectedActorId: '' },
  ])('rejects malformed scope before an app lookup (%j)', async (value) => {
    expect(await readMessageThreadAction(value as typeof scope, {})).toMatchObject({
      status: 'error',
    });
    expect(await postThreadReplyAction(value as typeof scope, data())).toMatchObject({
      status: 'error',
    });
    expect(await setThreadSubscriptionAction(value as typeof scope, true)).toMatchObject({
      status: 'error',
    });
    expect(fake.getApp).not.toHaveBeenCalled();
  });

  it.each([
    ['  \n', 'web-valid'],
    ['reply', ''],
    ['reply', 'nonce/invalid'],
  ])('rejects empty text or an unusable nonce before a write', async (body, nonce) => {
    expect(await postThreadReplyAction(scope, data(body, nonce))).toMatchObject({
      status: 'error',
    });
    expect(fake.app.postThreadReply).not.toHaveBeenCalled();
    expect(fake.save).not.toHaveBeenCalled();
  });
});
