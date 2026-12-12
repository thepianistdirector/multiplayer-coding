import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { PublicQuestClaim, type PublicQuestClaimState } from '../components/tanduna/PublicQuestClaim';
import { authReturnEntry, authReturnPath } from '../lib/auth-return';
import { publicClaimState, questRepositoryLinks } from '../lib/public-quest-claim';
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
    repositoryMatched: true,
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

it('only links a numbered completion to the repository saved on this quest', () => {
  const connection = { projectId: 'prj_demo', id: 'repo_1', htmlUrl: 'https://github.com/a/demo', fullName: 'a/demo' };
  const matched = questRepositoryLinks(connection, 'prj_demo', 'repo_1', 190);
  expect(matched).toEqual({
    repository: { fullName: 'a/demo', htmlUrl: connection.htmlUrl },
    mergedHref: 'https://github.com/a/demo/pull/190',
  });
  expect(questRepositoryLinks(connection, 'prj_demo', 'repo_1', null).mergedHref).toBeNull();
  for (const other of [null, { ...connection, projectId: 'prj_later' }, { ...connection, id: 'repo_replacement' }]) {
    expect(questRepositoryLinks(other, 'prj_demo', 'repo_1', 190)).toEqual({ repository: null, mergedHref: null });
  }
  expect(questRepositoryLinks(connection, 'prj_demo', null, 190)).toEqual({ repository: null, mergedHref: null });
});

describe('public quest claim state', () => {
  it('sends a signed-out visitor to sign in and back to the quest', async () => {
    expect(await publicClaimState(input())).toEqual({ kind: 'sign-in', repositoryMatched: true, href: authReturnEntry('/auth/sign-in', QUEST) });
  });

  it('offers join-and-claim to a signed-in non-member and a plain claim to a member', async () => {
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp([{ userId: 'usr_b', role: 'OWNER' }]) }))).toEqual({ kind: 'join', credit: 'linked' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp([{ userId: 'usr_a', role: 'MEMBER' }]) }))).toEqual({ kind: 'claim', credit: 'linked' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp([{ userId: 'usr_a', role: 'OBSERVER' }]) }))).toEqual({ kind: 'no-role' });
    // Without the member list the right button is unknown: no join-skipping claim, no claim for an observer.
    expect(await publicClaimState(input({ viewerId: 'usr_a', app: readApp(new Error('down')) }))).toEqual({ kind: 'unavailable' });
  });

  it('keeps a quest with an open prerequisite closed, even for a member', async () => {
    const app = readApp([{ userId: 'usr_a', role: 'MEMBER' }]);
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, prerequisites: [done, pending] }))).toEqual({ kind: 'waiting' });
    expect(await publicClaimState(input({ prerequisites: [done, pending] }))).toEqual({ kind: 'waiting' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, prerequisites: [done, { ...pending, status: 'CANCELLED' }] }))).toEqual({ kind: 'claim', credit: 'linked' });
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
    expect(mine).toMatchObject({ kind: 'claimed', mine: true, credit: 'missing', justClaimed: true });
  });

  it('does not look up a GitHub identity before confirming a member can claim', async () => {
    const getSourceControlIdentity = vi.fn(async () => null);
    const app = {
      getSourceControlIdentity,
      loadProjectWorkspace: async () => ({ members: [{ userId: 'usr_a', role: 'OBSERVER' }] }),
    } as never;
    expect(await publicClaimState(input({ viewerId: 'usr_a', app }))).toEqual({ kind: 'no-role' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, prerequisites: [pending] }))).toEqual({ kind: 'waiting' });
    expect(await publicClaimState(input({ viewerId: 'usr_a', app, publicationState: 'DRAFT' }))).toBeNull();
    expect(getSourceControlIdentity).not.toHaveBeenCalled();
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

  it('puts the account requirement before a claim without exposing the login', async () => {
    for (const member of [false, true]) {
      const memberships = member ? [{ userId: 'usr_a', role: 'MEMBER' }] : [];
      const missing = await publicClaimState(input({ viewerId: 'usr_a', app: readApp(memberships, false) }));
      const present = await publicClaimState(input({ viewerId: 'usr_a', app: readApp(memberships) }));
      const submit = member ? 'Claim this quest' : 'Join the project and claim';
      const html = render(missing!);
      expect(html).toContain('href="/me/settings#github-account-title"');
      expect(html).toContain('Link GitHub');
      expect(html.indexOf('Link GitHub')).toBeLessThan(html.indexOf(submit));
      expect(render(present!)).toContain('your linked GitHub account');
      expect(render(present!)).not.toContain('Link GitHub');
      expect(JSON.stringify([present, missing])).not.toContain('octo');
    }
    const unknown = await publicClaimState(input({
      viewerId: 'usr_a',
      app: { loadProjectWorkspace: async () => ({ members: [] }), getSourceControlIdentity: async () => { throw new Error('private outage'); } } as never,
    }));
    expect(render(unknown!)).toContain('couldn’t check your GitHub link');
    expect(render(unknown!)).toContain('Join the project and claim');
    expect(render(unknown!)).not.toMatch(/private outage|not linked|Link GitHub/);
  });

  it('keeps sign-in, claim and release available without promising a check on another repository', async () => {
    const getSourceControlIdentity = vi.fn(async () => null);
    const app = { getSourceControlIdentity, loadProjectWorkspace: async () => ({ members: [] }) } as never;
    const guest = render((await publicClaimState(input({ app })))!);
    expect(guest).toContain('GitHub account');
    expect(guest).toContain(authReturnEntry('/auth/sign-in', QUEST));
    const standalone = await publicClaimState(input({ viewerId: 'usr_a', app, repositoryMatched: false }));
    const html = render(standalone!);
    expect(html).toContain('href="/projects/demo/members"');
    expect(html).toContain('Join the project and claim');
    expect(html).not.toContain('Link GitHub');
    const claim = { userId: 'usr_b', displayName: 'Bea', claimedAt: Date.UTC(2026, 11, 9), note: 'Checks pending' };
    const task = { ...open, status: 'CLAIMED', claim } as never;
    const other = render((await publicClaimState(input({ task, viewerId: 'usr_a', app })))!);
    expect(other).toContain('Claim note');
    expect(other).toContain('Dec 9, 2026');
    expect(other).toContain('Checks pending');
    expect(other).not.toContain('Claim history');
    expect(other).not.toContain('/me/settings');
    const old = { ...open, status: 'CLAIMED', claim: { ...claim, claimedAt: Date.now() - 50 * 60 * 60_000 } } as never;
    const held = render((await publicClaimState(input({ task: old, viewerId: 'usr_b', app, repositoryMatched: false })))!);
    expect(held).toContain('Release this quest');
    expect(held).toContain('/projects/demo/members');
    expect(held).toContain('48-hour claim window has passed');
    expect(held).not.toContain('Only an open or merged pull request');
    expect(getSourceControlIdentity).not.toHaveBeenCalled();
  });

  it('preserves a release on identity failure and keeps a historic claim separate from a new one', async () => {
    const check = vi.fn(async () => { throw new Error('private outage'); });
    const app = { getSourceControlIdentity: check } as never;
    const claim = { userId: 'usr_a', displayName: 'Bea', claimedAt: 0, note: 'Waiting for review' };
    const page = async (status: string) => render((await publicClaimState(input({
      task: { ...open, status, claim } as never, viewerId: 'usr_a', justClaimed: true, app,
    })))!);
    const current = await page('CLAIMED');
    expect(current).toContain('Release this quest');
    expect(current).toContain('couldn’t check your GitHub link');
    for (const status of ['DONE', 'CANCELLED']) {
      const html = await page(status);
      expect(html).toContain('Waiting for review');
      expect(html).toMatch(/<details(?![^>]*\bopen\b)[^>]*>[\s\S]*?<summary[^>]*>Claim history[\s\S]*?Jan 1, 1970[\s\S]*?Waiting for review[\s\S]*?<\/details>/);
      expect(html).not.toContain('Who’s on it');
      expect(html).not.toMatch(/Release this quest|Claimed\. Copy|Link GitHub|couldn’t check/);
    }
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('usr_a');
  });

  it('renders each next step with its own words', () => {
    expect(render({ kind: 'sign-in', repositoryMatched: true, href: '/auth/sign-in?next=x' })).toContain('href="/auth/sign-in?next=x"');
    expect(render({ kind: 'join', credit: 'linked' })).toContain('Join the project and claim');
    expect(render({ kind: 'join', credit: 'linked' })).toContain('name="join" value="1"');
    expect(render({ kind: 'claim', credit: 'linked' })).toContain('Claim this quest');
    expect(render({ kind: 'claim', credit: 'linked' })).not.toContain('name="join"');
    expect(render({ kind: 'waiting' })).toContain('prerequisites are done');
    expect(render({ kind: 'unavailable' })).toContain('reload the page');
    expect(render({ kind: 'unavailable' })).not.toContain('<form');
    const claimed = render({ kind: 'claimed', name: 'Bea', mine: false, since: '2026-12-09', note: null, credit: null, justClaimed: false, canRelease: false });
    expect(claimed).toContain('<b>Bea</b>');
    expect(claimed).not.toContain('<form');
  });

  it('links the name to the Record, and leaves it plain without one', () => {
    const claimed = { kind: 'claimed', name: 'Bea', mine: false, since: '2026-12-09', note: null, credit: null, justClaimed: false, canRelease: false } as const;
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
