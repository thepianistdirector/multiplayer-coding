import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { acknowledgeChannelReadAction, readChannelHistoryAction } from '../app/p/[projectSlug]/channels/[channelId]/history-actions';

const fake = vi.hoisted(() => ({
  actor: null as { id: string } | null,
  app: { readChannelHistory: vi.fn(), advanceChannelRead: vi.fn() },
  getApp: vi.fn(), persist: vi.fn(), refresh: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => fake.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: fake.getApp, saveApp: fake.persist }));
vi.mock('next/cache', () => ({ revalidatePath: fake.refresh }));

const scope = { slug: 'history-project', channelId: 'chn_history', expectedActorId: 'alice' };
const readState = { readThrough: 7, observedArrivalCeiling: 9, unreadCount: 2, firstUnreadMessageId: 'msg_next' };

describe('channel history server bindings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fake.actor = { id: 'alice' };
    fake.getApp.mockResolvedValue(fake.app);
    fake.app.advanceChannelRead.mockResolvedValue(readState);
    fake.persist.mockResolvedValue(undefined);
  });

  it('passes scoped pagination to the authoritative query without saving or acknowledging', async () => {
    const page = { messages: [], readState };
    fake.app.readChannelHistory.mockResolvedValue(page);
    await expect(readChannelHistoryAction(scope, { before: 'saved-cursor' })).resolves.toEqual({ status: 'ok', value: page });
    expect(fake.app.readChannelHistory).toHaveBeenCalledExactlyOnceWith('history-project', 'chn_history', 'alice', { before: 'saved-cursor' });
    expect(fake.app.advanceChannelRead).not.toHaveBeenCalled();
    expect(fake.persist).not.toHaveBeenCalled();
    expect(fake.refresh).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'bob' }])('rejects delayed requests from a different session (%j)', async (actor) => {
    fake.actor = actor;
    expect(await readChannelHistoryAction(scope, {})).toMatchObject({ status: 'error', reload: true });
    expect(await acknowledgeChannelReadAction(scope, 'msg_seen')).toMatchObject({ status: 'error', reload: true });
    expect(fake.getApp).not.toHaveBeenCalled();
  });

  it('permits an anonymous read but never an anonymous acknowledgement', async () => {
    fake.actor = null;
    const anonymous = { ...scope, expectedActorId: null };
    fake.app.readChannelHistory.mockResolvedValue({ messages: [], readState: null });
    expect(await readChannelHistoryAction(anonymous, {})).toMatchObject({ status: 'ok' });
    expect(fake.app.readChannelHistory).toHaveBeenCalledWith(scope.slug, scope.channelId, null, {});
    expect(await acknowledgeChannelReadAction(anonymous, 'msg_seen')).toMatchObject({ status: 'error', reload: true });
    expect(fake.app.advanceChannelRead).not.toHaveBeenCalled();
  });

  it('rejects stale anonymous requests after sign-in', async () => {
    expect(await readChannelHistoryAction({ ...scope, expectedActorId: null }, {})).toMatchObject({ status: 'error', reload: true });
    expect(fake.getApp).not.toHaveBeenCalled();
  });

  it('persists the server-resolved message acknowledgement before revalidating or returning success', async () => {
    expect(await acknowledgeChannelReadAction(scope, 'msg_seen')).toEqual({ status: 'ok', value: readState });
    expect(fake.app.advanceChannelRead).toHaveBeenCalledExactlyOnceWith('alice', scope.slug, scope.channelId, 'msg_seen');
    expect(fake.persist).toHaveBeenCalledExactlyOnceWith(fake.app);
    expect(fake.persist.mock.invocationCallOrder[0]).toBeLessThan(fake.refresh.mock.invocationCallOrder[0]!);
    expect(fake.refresh).toHaveBeenCalledExactlyOnceWith('/p/history-project', 'layout');
  });

  it('does not confirm or invalidate navigation when persistence failed, and allows an explicit idempotent retry', async () => {
    fake.persist.mockRejectedValueOnce(new Error('sensitive database details'));
    const failed = await acknowledgeChannelReadAction(scope, 'msg_seen');
    expect(failed).toMatchObject({ status: 'error', reload: false });
    expect(JSON.stringify(failed)).not.toContain('sensitive');
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(await acknowledgeChannelReadAction(scope, 'msg_seen')).toEqual({ status: 'ok', value: readState });
    expect(fake.app.advanceChannelRead).toHaveBeenCalledTimes(2);
  });

  it.each(['NOT_FOUND', 'FORBIDDEN', 'PRIVATE_PROJECT'] as const)('collapses %s without exposing provider or resource details', async (code) => {
    fake.app.readChannelHistory.mockRejectedValue(new DomainError(code, 'private resource exists'));
    fake.app.advanceChannelRead.mockRejectedValue(new DomainError(code, 'private resource exists'));
    const expected = { status: 'error', message: 'This conversation is unavailable. Reload to continue.', reload: true };
    expect(await readChannelHistoryAction(scope, {})).toEqual(expected);
    expect(await acknowledgeChannelReadAction(scope, 'msg_seen')).toEqual(expected);
    expect(fake.persist).not.toHaveBeenCalled();
    expect(fake.refresh).not.toHaveBeenCalled();
  });

  it('offers Latest recovery for an invalid cursor without weakening backend validation', async () => {
    fake.app.readChannelHistory.mockRejectedValue(new DomainError('INVALID_INPUT', 'raw cursor detail'));
    expect(await readChannelHistoryAction(scope, { before: 'broken' })).toEqual({ status: 'error', message: 'This history position is unavailable. Open Latest to continue.', reload: false });
  });

  it.each([{ ...scope, slug: '../hidden' }, { ...scope, channelId: 'channel/other' }, null])('rejects malformed scope before any resource lookup (%j)', async (bad) => {
    expect(await readChannelHistoryAction(bad as typeof scope, {})).toMatchObject({ status: 'error', reload: true });
    expect(await acknowledgeChannelReadAction(bad as typeof scope, 'msg_seen')).toMatchObject({ status: 'error', reload: true });
    expect(fake.getApp).not.toHaveBeenCalled();
  });
});
