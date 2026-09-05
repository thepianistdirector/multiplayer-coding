import { describe, expect, it, vi } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { FOLLOW_FAILURE, saveProjectFollow } from '../lib/project-follow';
import { guardFormAction } from '../lib/conversation-form';

const idle = { status: 'idle', following: false } as const;
function form(intent = 'follow') {
  const data = new FormData();
  data.set('slug', 'public-project');
  data.set('intent', intent);
  return data;
}
function fixture() {
  let following = false;
  const calls: string[] = [];
  const app = {
    getPublicProject: vi.fn(async () => ({ id: 'project', slug: 'public-project', visibility: 'PUBLIC' })),
    followProject: vi.fn(async () => { calls.push('follow'); following = true; }),
    unfollowProject: vi.fn(async () => { calls.push('unfollow'); following = false; }),
    isFollowingProject: vi.fn(async () => { calls.push('read'); return following; }),
  };
  const deps = {
    actorId: async () => 'reader',
    app: async () => app as unknown as AppContract,
    persist: vi.fn(async () => { calls.push('persist'); }),
    revalidate: vi.fn(() => { calls.push('revalidate'); }),
  };
  return { app, calls, deps };
}
describe('public project follow form', () => {
  it('confirms persisted readback and repeats explicit follow without toggling', async () => {
    const { app, calls, deps } = fixture();
    const saved = await saveProjectFollow(idle, form(), deps);
    expect(saved).toEqual({ status: 'saved', following: true });
    expect(calls).toEqual(['follow', 'persist', 'read', 'revalidate']);
    expect(app.followProject).toHaveBeenCalledWith('reader', 'project');
    expect(await saveProjectFollow(saved, form(), deps)).toEqual(saved);
    expect(await saveProjectFollow(saved, form('unfollow'), deps)).toEqual({ status: 'saved', following: false });
    expect(app.unfollowProject).toHaveBeenCalledWith('reader', 'project');
  });
  it('keeps the last confirmed state after persistence failure and permits the same retry', async () => {
    const { deps } = fixture();
    deps.persist.mockRejectedValueOnce(new Error('disk unavailable'));
    const failed = await saveProjectFollow(idle, form(), deps);
    expect(failed).toEqual({ status: 'error', following: false, message: FOLLOW_FAILURE });
    expect(deps.revalidate).not.toHaveBeenCalled();
    expect(await saveProjectFollow(failed, form(), deps)).toEqual({ status: 'saved', following: true });
  });
  it('does not claim success when readback fails', async () => {
    const { app, deps } = fixture();
    app.isFollowingProject.mockRejectedValueOnce(new Error('read unavailable'));
    expect(await saveProjectFollow(idle, form(), deps)).toEqual({ status: 'error', following: false, message: FOLLOW_FAILURE });
    expect(deps.revalidate).not.toHaveBeenCalled();
  });
  it('preserves a confirmed following state through transport failure', async () => {
    const previous = { status: 'saved', following: true } as const;
    const action = guardFormAction(async () => { throw new Error('offline'); }, () => ({ ...previous, status: 'error' as const, message: FOLLOW_FAILURE }));
    expect(await action(previous, form('unfollow'))).toEqual({ status: 'error', following: true, message: FOLLOW_FAILURE });
  });
  it('rejects a missing intent without a write', async () => {
    const { app, deps } = fixture();
    expect((await saveProjectFollow(idle, form(''), deps)).status).toBe('error');
    expect(app.followProject).not.toHaveBeenCalled();
    expect(app.unfollowProject).not.toHaveBeenCalled();
  });
});
