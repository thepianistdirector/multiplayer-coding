import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { PublicQuestClaim, type PublicQuestClaimState } from '../components/tanduna/PublicQuestClaim';
import { authReturnEntry } from '../lib/auth-return';
import { publicClaimState } from '../lib/public-quest-claim';
import { loadQuestBoard, readQuestFilters } from '../lib/quest-board';
import { createTestApp, testQuery } from '../../../packages/server/tests/helpers/test-app';

const state = vi.hoisted(() => ({
  app: null as unknown,
  actor: null as null | { id: string },
  persisted: 0,
}));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: async () => {
    state.persisted += 1;
  },
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { to });
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { publicClaimAction, publicReleaseAction } = await import('../app/projects/[projectSlug]/quests/[taskId]/claim-action');

const SLUG = 'release-fixture';

async function fixture() {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'owner', email: 'release-owner@local.test', username: 'releaseowner', displayName: 'Owner', password: 'password123' });
  await app.createSeedUser({ id: 'bea', email: 'release-bea@local.test', username: 'releasebea', displayName: 'Bea', password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'Release fixture', slug: SLUG, tagline: 'Local only', descriptionMarkdown: 'Local only', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  const task = await app.createTask('owner', project.id, { title: 'Write a help paragraph', goal: 'Explain joining', body: 'Write it.', acceptanceCriteria: ['It explains joining'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null });
  await testQuery("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
  await app.joinCommunity('bea', project.id);
  state.app = app;
  return { app, task, quest: `/projects/${SLUG}/quests/${task.id}` };
}

function form(taskId: string) {
  const data = new FormData();
  data.set('slug', SLUG);
  data.set('taskId', taskId);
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

describe('release a claim from the public quest page', () => {
  beforeEach(() => {
    state.actor = null;
    state.persisted = 0;
  });

  it('gives the quest back to the board, and a second press changes nothing', async () => {
    const { app, task, quest } = await fixture();
    const front = async () => (await loadQuestBoard(app, readQuestFilters({}))).quests[0]!.task;
    expect((await front()).claim).toBeNull();
    state.actor = { id: 'bea' };
    expect(await redirected(() => publicClaimAction({ status: 'idle' }, form(task.id)))).toBe(`${quest}?claim=claimed`);
    expect((await front()).claim?.userId).toBe('bea');
    expect(state.persisted).toBe(1);
    state.persisted = 0;
    expect(await redirected(() => publicReleaseAction({ status: 'idle' }, form(task.id)))).toBe(`${quest}?claim=released`);
    expect((await front()).claim).toBeNull();
    const back = (await app.getScopedTask(SLUG, task.id, 'owner')).task;
    expect(back.status).toBe('READY');
    expect(back.claim).toBeNull();
    expect(state.persisted).toBe(1);

    expect(await redirected(() => publicReleaseAction({ status: 'idle' }, form(task.id)))).toBe(`${quest}?claim=released`);
    expect(state.persisted).toBe(1);
  });

  it('never releases someone else’s claim, even for a maintainer pressing a stale button', async () => {
    const { app, task } = await fixture();
    await app.claimTask('bea', task.id, null);
    state.actor = { id: 'owner' };
    await redirected(() => publicReleaseAction({ status: 'idle' }, form(task.id)));
    expect((await app.getScopedTask(SLUG, task.id, 'owner')).task.claim?.userId).toBe('bea');
    expect(state.persisted).toBe(0);
  });

  it('sends a signed-out visitor to sign in and back, writing nothing', async () => {
    const { app, task, quest } = await fixture();
    await app.claimTask('bea', task.id, null);
    expect(await redirected(() => publicReleaseAction({ status: 'idle' }, form(task.id)))).toBe(authReturnEntry('/auth/sign-in', quest));
    expect((await app.getScopedTask(SLUG, task.id, 'owner')).task.claim?.userId).toBe('bea');
  });
});

describe('who sees Release', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  const idle = async () => ({ status: 'idle' }) as const;
  const render = (claim: PublicQuestClaimState, justReleased = false) =>
    renderToStaticMarkup(createElement(PublicQuestClaim, { state: claim, slug: 'demo', taskId: 'tsk_1', action: idle, releaseAction: idle, justReleased }));
  const claimed = { kind: 'claimed', name: 'Bea', mine: true, since: '2026-12-09', note: null, credit: 'linked', justClaimed: false, canRelease: true } as const;

  it('only the holder of a plain claim', async () => {
    expect(render(claimed)).toContain('Release this quest');
    expect(render({ ...claimed, mine: false, canRelease: false })).not.toContain('Release this quest');

    const app = { getSourceControlIdentity: async () => ({ login: 'octo' }), loadProjectWorkspace: async () => ({ members: [] }) } as never;
    const task = (status: string) => ({ status, supersession: null, claim: { userId: 'usr_b', displayName: 'Bea', claimedAt: 0, note: null } }) as never;
    const base = { app, repositoryMatched: true, projectSlug: 'demo', publicationState: 'PUBLISHED', prerequisites: [], questPath: '/projects/demo/quests/tsk_1', justClaimed: false };
    expect(await publicClaimState({ ...base, task: task('CLAIMED'), viewerId: 'usr_b' })).toMatchObject({ canRelease: true });
    expect(await publicClaimState({ ...base, task: task('CLAIMED'), viewerId: 'usr_c' })).toMatchObject({ canRelease: false });
    expect(await publicClaimState({ ...base, task: task('IN_PROGRESS'), viewerId: 'usr_b' })).toMatchObject({ canRelease: false });
  });

  it('confirms the release once the quest is open again', () => {
    expect(render({ kind: 'claim', credit: 'linked' }, true)).toContain('Released. The quest is back on the board.');
    expect(render(claimed, true)).not.toContain('Released.');
    // Someone else claimed it in between: the box names them instead.
    expect(render({ ...claimed, mine: false, canRelease: false }, true)).not.toContain('Released.');
  });
});
