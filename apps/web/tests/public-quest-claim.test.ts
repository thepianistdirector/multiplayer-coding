import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { PublicQuestClaim, type PublicQuestClaimState } from '../components/tanduna/PublicQuestClaim';
import { authReturnEntry, authReturnPath } from '../lib/auth-return';
import { publicClaimState } from '../lib/public-quest-claim';
import type { TaskPrerequisite } from '../lib/task-prerequisites';

const state = vi.hoisted(() => ({
  app: null as unknown,
  actor: null as null | { id: string },
  persisted: 0,
  revalidated: [] as string[],
}));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: async () => {
    state.persisted += 1;
  },
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor }));
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => state.revalidated.push(path) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { to });
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { publicClaimAction } = await import('../app/projects/[projectSlug]/quests/[taskId]/claim-action');

const QUEST = '/projects/demo/quests/tsk_1';
const open = { status: 'READY', claim: null, supersession: null } as const;
const done: TaskPrerequisite = { taskId: 'tsk_0', title: 'Before', status: 'DONE', read: 'available' };
const pending: TaskPrerequisite = { ...done, status: 'READY' };

function readApp(members: { userId: string; role: string }[] | Error, linked = true) {
  return {
    loadProjectWorkspace: vi.fn(async () => {
      if (members instanceof Error) throw members;
      return { members: members.map((m) => ({ ...m, sponsored: false, displayName: m.userId })) };
    }),
    getSourceControlIdentity: vi.fn(async () => (linked ? { login: 'octo' } : null)),
  } as never;
}

function input(overrides: Partial<Parameters<typeof publicClaimState>[0]> = {}) {
  return {
    app: readApp([]),
    projectSlug: 'demo',
    task: open,
    publicationState: 'PUBLISHED',
    prerequisites: [],
    viewerId: null,
    questPath: QUEST,
    justClaimed: false,
    ...overrides,
  } as Parameters<typeof publicClaimState>[0];
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function redirected(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if ((error as { to?: string }).to) return (error as { to: string }).to;
    throw error;
  }
  throw new Error('expected a redirect');
}

describe('sign-in return to a public quest', () => {
  it('accepts exactly a public quest path', () => {
    expect(authReturnPath(QUEST)).toBe(QUEST);
    expect(authReturnEntry('/auth/sign-in', QUEST)).toBe(`/auth/sign-in?next=${encodeURIComponent(QUEST)}`);
    for (const bad of [`${QUEST}/brief`, `${QUEST}?x=1`, '/projects/demo/quests/', '/projects/demo/quests/new', '/projects/demo/tasks/new', '//evil.test/projects/a/tasks/b']) {
      expect(authReturnPath(bad), bad).toBeNull();
    }
  });
});

describe('public quest claim state', () => {
  it('sends a signed-out visitor to sign in and back to the quest', async () => {
    expect(await publicClaimState(input())).toEqual({ kind: 'sign-in', href: authReturnEntry('/auth/sign-in', QUEST) });
  });

  it('offers join-and-claim to a signed-in non-member and a plain claim to a member', async () => {
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp([{ userId: 'usr_b', role: 'OWNER' }]) }))).toEqual({ kind: 'join' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp([{ userId: 'usr_a', role: 'MEMBER' }]) }))).toEqual({ kind: 'claim' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp([{ userId: 'usr_a', role: 'OBSERVER' }]) }))).toEqual({ kind: 'no-role' });
    // Without the member list the right button is unknown: no join-skipping claim, no claim for an observer.
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp(new Error('down')) }))).toEqual({ kind: 'unavailable' });
  });

  it('keeps a quest with an open prerequisite closed, even for a member', async () => {
    const app = readApp([{ userId: 'usr_a', role: 'MEMBER' }]);
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, prerequisites: [done, pending] }))).toEqual({ kind: 'waiting' });
    expect(await publicClaimState(input({ prerequisites: [done, pending] }))).toEqual({ kind: 'waiting' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, prerequisites: [done, { ...pending, status: 'CANCELLED' }] }))).toEqual({ kind: 'claim' });
    // An unread prerequisite is not assumed done.
    const unread: TaskPrerequisite = { taskId: 'tsk_9', title: null, status: null, read: 'not_loaded' };
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, prerequisites: [done, unread] }))).toEqual({ kind: 'unavailable' });
  });

  it('names who holds the claim, never the raw user ID', async () => {
    const claimed = { ...open, status: 'CLAIMED', claim: { userId: 'usr_b', displayName: 'Bea', claimedAt: Date.UTC(2026, 11, 9), note: null } };
    expect(await publicClaimState(input({ task: claimed as never }))).toMatchObject({ kind: 'claimed', name: 'Bea', mine: false, since: 'Dec 9, 2026' });
    const unnamed = { ...claimed, claim: { ...claimed.claim, displayName: 'usr_b' } };
    expect(await publicClaimState(input({ task: unnamed as never }))).toMatchObject({ name: 'A contributor' });
    const mine = await publicClaimState(input({ task: claimed as never, viewerId: 'usr_b', justClaimed: true, app: readApp([], false) }));
    expect(mine).toMatchObject({ kind: 'claimed', mine: true, needsGitHub: true, justClaimed: true });
  });

  it('gives the way to the claimer’s Record, when they have a username', async () => {
    const claim = { userId: 'usr_b', displayName: 'Bea', username: 'bea', claimedAt: Date.UTC(2026, 11, 9), note: null };
    const claimed = { ...open, status: 'CLAIMED', claim };
    expect(await publicClaimState(input({ task: claimed as never }))).toMatchObject({ name: 'Bea', profile: '/u/bea' });
    const unnamed = { ...claimed, claim: { ...claim, username: null } };
    expect(await publicClaimState(input({ task: unnamed as never }))).toMatchObject({ name: 'Bea', profile: null });
  });

  it('shows nothing for a superseded, unpublished or closed unclaimed quest', async () => {
    expect(await publicClaimState(input({ task: { ...open, supersession: { kind: 'closed' } } as never }))).toBeNull();
    expect(await publicClaimState(input({ publicationState: 'DRAFT' }))).toBeNull();
    expect(await publicClaimState(input({ task: { ...open, status: 'CANCELLED' } as never }))).toBeNull();
  });
});

describe('public quest claim box', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  const render = (claim: PublicQuestClaimState) =>
    renderToStaticMarkup(
      createElement(PublicQuestClaim, { state: claim, slug: 'demo', taskId: 'tsk_1', action: async () => ({ status: 'idle' }), releaseAction: async () => ({ status: 'idle' }) }),
    );

  it('renders each next step with its own words', () => {
    expect(render({ kind: 'sign-in', href: '/auth/sign-in?next=x' })).toContain('href="/auth/sign-in?next=x"');
    expect(render({ kind: 'join' })).toContain('Join the project and claim');
    expect(render({ kind: 'join' })).toContain('name="join" value="1"');
    expect(render({ kind: 'claim' })).toContain('Claim this quest');
    expect(render({ kind: 'claim' })).not.toContain('name="join"');
    expect(render({ kind: 'waiting' })).toContain('prerequisites are done');
    expect(render({ kind: 'unavailable' })).toContain('reload the page');
    expect(render({ kind: 'unavailable' })).not.toContain('<form');
    const claimed = render({ kind: 'claimed', name: 'Bea', mine: false, since: '2026-12-09', note: null, needsGitHub: false, justClaimed: false, canRelease: false });
    expect(claimed).toContain('<b>Bea</b>');
    expect(claimed).not.toContain('<form');
  });

  it('links the name to the Record, and leaves it plain without one', () => {
    const claimed = { kind: 'claimed', name: 'Bea', mine: false, since: '2026-12-09', note: null, needsGitHub: false, justClaimed: false, canRelease: false } as const;
    expect(render({ ...claimed, profile: '/u/bea' })).toMatch(/<a [^>]*href="\/u\/bea"[^>]*><b>Bea<\/b><\/a>/);
    expect(render(claimed)).not.toContain('<a ');
  });
});

describe('public claim action', () => {
  beforeEach(() => {
    state.actor = null;
    state.persisted = 0;
    state.revalidated = [];
  });

  function writeApp(claim: () => Promise<unknown> = async () => ({}), visibility = 'UNLISTED') {
    const calls: string[] = [];
    state.app = {
      getScopedTask: vi.fn(async (slug: string, taskId: string) => {
        calls.push(`read:${slug}:${taskId}`);
        return { project: { id: 'prj_1', slug, visibility }, task: { id: taskId } };
      }),
      joinCommunity: vi.fn(async (userId: string, projectId: string) => {
        calls.push(`join:${userId}:${projectId}`);
        return {};
      }),
      claimTask: vi.fn(async (userId: string, taskId: string, note: unknown) => {
        calls.push(`claim:${userId}:${taskId}:${String(note)}`);
        return claim();
      }),
    };
    return calls;
  }

  it('sends a signed-out visitor to sign in and back, writing nothing', async () => {
    const calls = writeApp();
    const to = await redirected(() => publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1' })));
    expect(to).toBe(authReturnEntry('/auth/sign-in', QUEST));
    expect(calls).toEqual([]);
  });

  it('joins first only when asked, then claims and returns to the quest', async () => {
    state.actor = { id: 'usr_a' };
    const calls = writeApp();
    const to = await redirected(() => publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1', join: '1' })));
    expect(calls).toEqual(['read:demo:tsk_1', 'join:usr_a:prj_1', 'claim:usr_a:tsk_1:null']);
    expect(to).toBe(`${QUEST}?claim=claimed`);
    expect(state.persisted).toBe(1);
    expect(state.revalidated).toContain(QUEST);

    const plain = writeApp();
    await redirected(() => publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1' })));
    expect(plain).toEqual(['read:demo:tsk_1', 'claim:usr_a:tsk_1:null']);
  });

  it('leaves joining a public project to the claim itself, so a refused claim joins nobody', async () => {
    state.actor = { id: 'usr_a' };
    const calls = writeApp(undefined, 'PUBLIC');
    await redirected(() => publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1', join: '1' })));
    expect(calls).toEqual(['read:demo:tsk_1', 'claim:usr_a:tsk_1:null']);

    state.persisted = 0;
    const refused = writeApp(async () => {
      throw new DomainError('INVALID_STATE', 'Task cannot be claimed in its current state');
    }, 'PUBLIC');
    expect(await publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1', join: '1' }))).toEqual({
      status: 'error',
      message: 'This quest can no longer be claimed. Reload the page to see its current status.',
    });
    expect(refused).toEqual(['read:demo:tsk_1', 'claim:usr_a:tsk_1:null']);
    expect(state.persisted).toBe(0);
  });

  it('reports a refused claim without claiming success', async () => {
    state.actor = { id: 'usr_a' };
    writeApp(async () => {
      throw new DomainError('INVALID_STATE', "Finish this quest's prerequisites first: tsk_0");
    });
    const result = await publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1', join: '1' }));
    expect(result).toEqual({ status: 'error', message: 'You joined the project, but this quest can no longer be claimed. Reload the page to see its current status.' });
    // The join is saved; the claim is not announced.
    expect(state.persisted).toBe(1);
    expect(state.revalidated).not.toContain(QUEST);

    writeApp(async () => {
      throw new DomainError('FORBIDDEN', 'Project membership with channel.write is required');
    });
    expect(await publicClaimAction({ status: 'idle' }, form({ slug: 'demo', taskId: 'tsk_1' }))).toEqual({
      status: 'error',
      message: 'Your role in this project cannot claim quests. Ask a maintainer.',
    });
  });
});

describe('the guide describes the claim the quest page offers', () => {
  it('points contributors at the quest page box, not only the workspace', async () => {
    const { findGuideSection } = await import('../components/tanduna/GuideContent');
    const step = findGuideSection('work-with-your-agent')?.steps.find((item) => item.title === 'Claim the quest');
    expect(step?.body).toContain('Claim this quest');
    expect(step?.body).toContain('Join the project and claim');
    expect(step?.body).toContain('Sign in to claim it');
    expect(step?.body).toContain('joins you and claims it in one step');
    expect(step?.body).toContain('confirmed done or cancelled');
  });
});
