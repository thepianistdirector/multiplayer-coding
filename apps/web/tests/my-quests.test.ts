import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClaimedQuest, GauntletPullView } from '@multiplayer/server';
import { DomainError } from '@multiplayer/domain';
import { loadMyQuests, questPulls, verdictOf } from '../lib/my-quests';

const state = vi.hoisted(() => ({ actor: null as null | Record<string, unknown>, app: null as unknown }));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app }));
vi.mock('../lib/scoped', () => ({ listActorProjects: async () => [] }));
vi.mock('next/navigation', () => ({ usePathname: () => '/me', useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

const { default: Home } = await import('../app/me/page');

function pull(number: number, updatedAt: number, status: GauntletPullView['status'], pullState: GauntletPullView['pullState'] = 'open'): GauntletPullView {
  return {
    number, title: `PR ${number}`, htmlUrl: `https://github.com/o/r/pull/${number}`, pullState, draft: false, headSha: 'a'.repeat(40),
    authorLogin: 'octo', status, checks: [], changedLines: 10, budget: 600, evaluatedAt: updatedAt, publishState: 'PUBLISHED', updatedAt,
  };
}
const quest = (taskId: string, status: string): ClaimedQuest => ({ taskId, title: `Quest ${taskId}`, status, claimedAt: Date.UTC(2026, 11, 9), projectSlug: 'demo', projectName: 'Demo' });

describe('my quests rows', () => {
  it('shows the newest pull request, with its verdict, even when an older one was re-checked later', () => {
    expect(questPulls([])).toEqual([]);
    expect(questPulls([pull(3, 900, 'BOUNCED'), pull(4, 200, 'PASSED', 'merged')])).toEqual([
      { number: 4, htmlUrl: 'https://github.com/o/r/pull/4', state: 'merged', verdict: { label: 'Gauntlet passed', tone: 'success' } },
      { number: 3, htmlUrl: 'https://github.com/o/r/pull/3', state: 'open', verdict: { label: 'Bounced', tone: 'danger' } },
    ]);
    expect(verdictOf(pull(1, 1, 'BOUNCED'))).toEqual({ label: 'Bounced', tone: 'danger' });
    expect(verdictOf(pull(1, 1, null))).toEqual({ label: 'Gauntlet checking', tone: 'muted' });
  });

  it('marks only the row whose pull requests could not be read, and drops a quest that turned unreadable', async () => {
    const app = {
      listClaimedQuests: vi.fn(async () => [quest('tsk_a', 'CLAIMED'), quest('tsk_b', 'IN_REVIEW'), quest('tsk_c', 'CLAIMED')]),
      getQuestGauntlet: vi.fn(async (_slug: string, taskId: string) => {
        if (taskId === 'tsk_b') throw new Error('down');
        if (taskId === 'tsk_c') throw new DomainError('NOT_FOUND', 'Task not found');
        return { pulls: [pull(7, 5, 'PASSED')] };
      }),
    };
    const rows = await loadMyQuests(app as never, 'usr_a');
    expect(rows.map((row) => row.taskId)).toEqual(['tsk_a', 'tsk_b']);
    expect(rows.map((row) => row.pulls === 'unavailable' ? 'unavailable' : row.pulls[0]?.number)).toEqual([7, 'unavailable']);
    expect(app.getQuestGauntlet).toHaveBeenCalledWith('demo', 'tsk_a', 'usr_a');
  });
});

describe('your quests on the home page', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('come first, point to the board when nothing is held, and keep closed ones apart', async () => {
    state.actor = { id: 'usr_a', displayName: 'Ana', username: 'ana', isJamHost: false };
    state.app = { inbox: async () => [], countReviewQueue: async () => 0, listClaimedQuests: async () => [], getQuestGauntlet: async () => ({ pulls: [] }) };
    const empty = renderToStaticMarkup(await Home());
    expect(empty).toContain('You hold no open quest.');
    expect(empty).toContain('href="/quests"');
    const main = empty.split('<main')[1]?.split('</main>')[0];
    expect(main).toContain('href="/me/settings"');
    expect(main).toContain('href="/u/ana"');
    expect(main).not.toContain('href="/review"');

    state.app = {
      inbox: async () => [], countReviewQueue: async () => 0,
      listClaimedQuests: async () => [quest('tsk_a', 'CLAIMED'), quest('tsk_d', 'DONE')],
      getQuestGauntlet: async (_slug: string, taskId: string) => ({ pulls: taskId === 'tsk_d' ? [pull(9, 1, 'PASSED', 'merged')] : [] }),
    };
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain('href="/projects/demo/quests/tsk_a"');
    expect(html).toContain('1 active claim');
    expect(html.indexOf('href="/projects/demo/quests/tsk_a"')).toBeLessThan(html.indexOf('id="inbox-title"'));
    expect(html.indexOf('id="inbox-title"')).toBeLessThan(html.indexOf('id="projects-title"'));
    expect(html).toContain('No pull request yet');
    expect(html.indexOf('Done or cancelled')).toBeLessThan(html.indexOf('PR #9'));
    expect(html).toContain('Gauntlet passed');
  });

  it('keeps the newest PR visible and lets the contributor check the verdict of every earlier PR', async () => {
    state.actor = { id: 'usr_a', displayName: 'Ana', username: 'ana', isJamHost: false };
    state.app = {
      inbox: async () => [], countReviewQueue: async () => 0,
      listClaimedQuests: async () => [quest('tsk_a', 'IN_REVIEW'), { ...quest('tsk_b', 'CLAIMED'), projectSlug: 'maps' }],
      getQuestGauntlet: async (slug: string) => ({
        pulls: slug === 'maps' ? [] : [pull(3, 900, 'BOUNCED', 'closed'), pull(5, 100, 'PASSED'), pull(4, 600, null)],
      }),
    };
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain('href="/projects/maps/quests/tsk_b"');
    expect(html).toMatch(/PR #5[\s\S]*?Gauntlet passed[\s\S]*?<details[\s\S]*?<summary[^>]*>2 earlier pull requests<\/summary>/);
    const earlier = html.split('2 earlier pull requests')[1]?.split('</details>')[0];
    expect(earlier).toMatch(/pull\/4"[\s\S]*?PR #4[\s\S]*?Gauntlet checking[\s\S]*?pull\/3"[\s\S]*?PR #3 · closed[\s\S]*?Bounced/);
  });

  it('shows the UTC deadline only in the final 12 hours and explains the exact boundary', async () => {
    const row = quest('tsk_window', 'CLAIMED');
    const end = Date.UTC(2026, 11, 11);
    state.actor = { id: 'usr_a', displayName: 'Ana', username: 'ana' };
    state.app = {
      inbox: async () => [], countReviewQueue: async () => 0,
      listClaimedQuests: async () => [row, ...['IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED'].map((s) => quest(s, s))],
      getQuestGauntlet: async () => ({ pulls: [] }),
    };
    const clock = vi.spyOn(Date, 'now');
    const at = async (ms: number) => {
      clock.mockReturnValue(ms);
      return renderToStaticMarkup(await Home());
    };
    try {
      const threshold = end - 12 * 60 * 60 * 1000;
      expect(await at(threshold - 1)).not.toContain('claim-window');
      const early = await at(threshold);
      expect(early.match(/class="td-claim-window"/g)).toHaveLength(1);
      expect(early).toMatch(/href="\/projects\/demo\/quests\/tsk_window"[\s\S]*?<time dateTime="2026-12-11T00:00:00.000Z">Dec 11, 2026, 12:00 AM UTC<\/time>/);
      expect(early).toContain('your own open or merged pull request');
      expect(await at(end - 1)).toContain('data-urgent="true"');
      for (const time of [end, end + 30_000]) {
        const later = await at(time);
        expect(later).toContain('48 hours have passed');
        expect(later).not.toMatch(/data-urgent="true"|claim has expired|claim was released/i);
      }
    } finally {
      clock.mockRestore();
    }
  });

  it('puts the earliest actionable deadline first without reshuffling the other claims', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 10, 18));
    state.actor = { id: 'usr_a', displayName: 'Ana', username: 'ana' };
    state.app = {
      inbox: async () => [], countReviewQueue: async () => 0,
      listClaimedQuests: async () => [
        { ...quest('recent', 'CLAIMED'), claimedAt: Date.UTC(2026, 11, 10) },
        quest('review', 'IN_REVIEW'), quest('second', 'CLAIMED'),
        { ...quest('first', 'CLAIMED'), claimedAt: Date.UTC(2026, 11, 8, 20) },
        { ...quest('past', 'CLAIMED'), claimedAt: Date.UTC(2026, 11, 8) },
      ],
      getQuestGauntlet: async () => ({ pulls: [] }),
    };
    try {
      const html = renderToStaticMarkup(await Home());
      const ids = [...html.matchAll(/href="\/projects\/demo\/quests\/(\w+)"/g)].map((m) => m[1]);
      expect(ids).toEqual(['first', 'second', 'recent', 'review', 'past']);
    } finally {
      clock.mockRestore();
    }
  });

  it('does not infer ownership from an open, merged or unreadable pull history', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 10, 18));
    state.actor = { id: 'usr_a', displayName: 'Ana', username: 'ana' };
    const kinds = ['open', 'merged', 'closed', 'unreadable'] as const;
    state.app = {
      inbox: async () => [], countReviewQueue: async () => 0,
      listClaimedQuests: async () => kinds.map((s) => quest(s, 'CLAIMED')),
      getQuestGauntlet: async (_slug: string, taskId: typeof kinds[number]) => {
        if (taskId === 'unreadable') throw new Error('offline');
        return { pulls: [pull(2, 200, 'BOUNCED', 'closed'), pull(1, 100, 'PASSED', taskId)] };
      },
    };
    try {
      const html = renderToStaticMarkup(await Home());
      expect(html.match(/your own open or merged pull request/g)).toHaveLength(4);
      expect(html.match(/data-urgent="true"/g)).toHaveLength(1);
      expect(html).toMatch(/Quest closed[\s\S]*?data-urgent="true"/);
      expect(html).toContain('Pull requests could not be read');
      expect(html).not.toMatch(/your claim is safe|your claim is protected/i);
    } finally {
      clock.mockRestore();
    }
  });

  it('links to the exact total awaiting review and keeps Home usable when the count is unavailable', async () => {
    state.actor = { id: 'usr_a', displayName: 'Ana', username: 'ana' };
    const countReviewQueue = vi.fn().mockResolvedValueOnce(107).mockRejectedValueOnce(new Error('Read failed'));
    state.app = { inbox: async () => [], listClaimedQuests: async () => [], countReviewQueue };
    const html = renderToStaticMarkup(await Home());
    expect(html.match(/107 pull requests awaiting review/g)).toHaveLength(2);
    const home = html.split('<main')[1];
    expect(home).toContain('href="/review"');
    expect(home).toContain('Review 107 pull requests');
    expect(countReviewQueue).toHaveBeenCalledWith('usr_a');
    const fallback = renderToStaticMarkup(await Home());
    expect(fallback).toContain('You hold no open quest.');
    expect(fallback).not.toContain('Review 0 pull requests');
    expect(fallback).not.toContain('Read failed');
    expect(fallback).not.toContain('td-review-count');
    expect(countReviewQueue).toHaveBeenCalledTimes(2);
  });

  it('asks a signed-out visitor to sign in', async () => {
    state.actor = null;
    expect(renderToStaticMarkup(await Home())).toContain('Sign in to see your quests');
  });
});
