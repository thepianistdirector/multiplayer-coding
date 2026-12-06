import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { setMessageReactionAction } from '../app/p/[projectSlug]/channels/[channelId]/reaction-actions';

const fake = vi.hoisted(() => ({
  actor: null as { id: string } | null,
  app: { setMessageReaction: vi.fn() },
  getApp: vi.fn(),
  persist: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => fake.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: fake.getApp, saveApp: fake.persist }));
const scope = { slug: 'test-reactions', channelId: 'chn_public', expectedActorId: 'alice' };
const value = {
  messageId: 'msg_one',
  version: 1,
  reactions: [{ key: 'like', count: 1, viewerReacted: true }],
};

describe('message reaction server binding', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fake.actor = { id: 'alice' };
    fake.getApp.mockResolvedValue(fake.app);
    fake.app.setMessageReaction.mockResolvedValue(value);
    fake.persist.mockResolvedValue(undefined);
  });
  it('confirms an explicit scoped set only after persistence completes', async () => {
    let release!: () => void;
    fake.persist.mockImplementation(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    let done = false;
    const result = setMessageReactionAction(scope, 'msg_one', 'like', true).then((r) => {
      done = true;
      return r;
    });
    await vi.waitFor(() => expect(fake.persist).toHaveBeenCalledExactlyOnceWith(fake.app));
    expect(done).toBe(false);
    expect(fake.app.setMessageReaction).toHaveBeenCalledExactlyOnceWith(
      'alice',
      scope.slug,
      scope.channelId,
      'msg_one',
      'like',
      true,
    );
    release();
    expect(await result).toEqual({ status: 'saved', value });
  });
  it.each([null, { id: 'bob' }])(
    'rejects absent or changed actors before loading a resource (%j)',
    async (actor) => {
      fake.actor = actor;
      expect(await setMessageReactionAction(scope, 'msg_one', 'like', true)).toMatchObject({
        status: 'error',
        reload: true,
      });
      expect(fake.getApp).not.toHaveBeenCalled();
    },
  );
  it.each([
    null,
    { ...scope, slug: '../private' },
    { ...scope, channelId: 'bad/channel' },
    { ...scope, expectedActorId: null },
  ])('rejects malformed scope (%j)', async (bad) => {
    expect(
      await setMessageReactionAction(bad as typeof scope, 'msg_one', 'like', true),
    ).toMatchObject({ status: 'error', reload: true });
    expect(fake.getApp).not.toHaveBeenCalled();
  });
  it('rejects nonboolean intent and malformed message IDs', async () => {
    expect(
      await setMessageReactionAction(scope, 'msg_one', 'like', 'false' as unknown as boolean),
    ).toMatchObject({ status: 'error', reload: true });
    expect(await setMessageReactionAction(scope, '../other', 'like', true)).toMatchObject({
      status: 'error',
      reload: true,
    });
    expect(fake.getApp).not.toHaveBeenCalled();
  });
  it.each(['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT', 'INVALID_INPUT'] as const)(
    'does not enumerate resources for %s',
    async (code) => {
      fake.app.setMessageReaction.mockRejectedValue(
        new DomainError(code, 'sensitive resource details'),
      );
      const result = await setMessageReactionAction(scope, 'msg_one', 'like', true);
      expect(result).toEqual({
        status: 'error',
        message: 'This reaction is unavailable. Reload the conversation to continue.',
        reload: true,
      });
      expect(fake.persist).not.toHaveBeenCalled();
    },
  );
  it('offers a same-intent retry after an unconfirmed persistence result', async () => {
    fake.persist.mockRejectedValueOnce(new Error('provider secrets'));
    expect(await setMessageReactionAction(scope, 'msg_one', 'like', true)).toEqual({
      status: 'error',
      message: 'The server could not confirm your reaction. Retry to confirm it.',
      reload: false,
    });
    expect(await setMessageReactionAction(scope, 'msg_one', 'like', true)).toEqual({
      status: 'saved',
      value,
    });
    expect(fake.app.setMessageReaction.mock.calls).toEqual(
      Array(2).fill(['alice', scope.slug, scope.channelId, 'msg_one', 'like', true]),
    );
  });
});
