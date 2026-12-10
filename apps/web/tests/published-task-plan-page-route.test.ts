import { afterAll, beforeAll, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import React, { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DomainError } from '@multiplayer/domain';
import type { AppContract, PublishedTaskPlanHeaderPage, PublishedTaskPlanTaskPage, TaskPublication } from '@multiplayer/server';
import PublishedRoadmapPage from '../app/projects/[projectSlug]/roadmap/page';
import { UNUSED, UNUSED_NUMBER, frozenRecords, chained, headerOf, pageOf, small, thousand } from './published-task-plan-page-fixtures';

/*
 * The public roadmap route against a spied app. The spy answers only the two
 * bounded reads plus the project read; any other contract method, including the
 * full publication list and the full publication getter, fails the render. The
 * tests check which reads the route performs with which cursors, that the
 * rendered links keep the header cursor and every other listed plan's cursor,
 * that unknown-plan and duplicated cursor entries are dropped or reset, that
 * speculative prefetch is off on paging and proposal links, and that a failed
 * read fails the page instead of showing an empty or finished plan.
 */

const state = vi.hoisted(() => ({ app: null as unknown }));

vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ href, prefetch, className, children }: { href: string; prefetch?: boolean; className?: string; children?: unknown }) =>
      createElement('a', { href, className, 'data-prefetch': prefetch === undefined ? 'default' : String(prefetch) }, children as never),
  };
});

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

interface Call {
  method: string;
  args: unknown[];
}

type Handler = (...args: never[]) => unknown;

/** An app whose every read is recorded and whose unexpected reads throw, so a full-getter fallback cannot pass. */
function spyApp(handlers: Record<string, Handler>, calls: Call[]): AppContract {
  const target = {};
  return new Proxy(target, {
    get(_, key) {
      if (typeof key !== 'string' || key === 'then') return undefined;
      const handler = Object.hasOwn(handlers, key) ? handlers[key] : undefined;
      if (!handler) throw new Error(`Unexpected app read: ${key}`);
      return (...args: unknown[]) => {
        calls.push({ method: key, args });
        return handler(...(args as never[]));
      };
    },
  }) as AppContract;
}

const oneTwenty = chained('tpub_120', 120, 1);
const plans: Record<string, TaskPublication> = { tpub_1000: thousand, tpub_120: oneTwenty, tpub_small: small };
const BASE = '/projects/demo/roadmap';

/** The file backend's cursor rules in miniature: a known cursor pages, an unknown one resets that plan. */
function backend(cursors: Record<string, number>, calls: Call[], headers?: Partial<PublishedTaskPlanHeaderPage>) {
  const fail = (what: string) => () => {
    throw new Error(`${what} must never be read by the bounded roadmap`);
  };
  return spyApp(
    {
      getPublicProject: async (slug: string) => ({ id: 'project-demo', name: 'Demo project', slug, visibility: 'PUBLIC' }),
      getProjectRoadmap: async () => ({ roadmap: null, updatedAt: null }),
      getProjectProgress: async (slug: string) => ({ project: { id: 'project-demo', slug }, progress: { total: 1123, done: 0, active: 0, blocked: 0, cancelled: 0 }, waves: { total: 10, done: 0 }, originalBaseline: null }),
      listPublishedTaskPlanHeaders: async (): Promise<PublishedTaskPlanHeaderPage> => ({
        plans: [thousand, oneTwenty, small].map(headerOf),
        nextCursor: 'H2',
        reset: false,
        ...headers,
      }),
      getPublishedTaskPlanTaskPage: async (_slug: string, publicationId: string, _viewer: null, input: { pageSize?: number; cursor?: string }): Promise<PublishedTaskPlanTaskPage> => {
        const item = plans[publicationId];
        if (!item) throw new DomainError('NOT_FOUND', 'Task publication not found');
        if (input.cursor === undefined) return pageOf(item, 0, 50);
        const start = Object.hasOwn(cursors, input.cursor) ? cursors[input.cursor] : undefined;
        return start === undefined ? pageOf(item, 0, 50, true) : pageOf(item, start, 50);
      },
      listPublishedTaskPlans: fail('the full publication list'),
      getTaskPublication: fail('the full publication getter'),
      getScopedTask: fail('the current task'),
    },
    calls,
  );
}

async function render(query: Record<string, string | string[] | undefined>): Promise<{ html: string; tree: ReactElement }> {
  const tree = await PublishedRoadmapPage({ params: Promise.resolve({ projectSlug: 'demo' }), searchParams: Promise.resolve(query) });
  const main = [...elements(tree)].find((element) => element.type === 'main');
  assert.ok(main, 'the route renders a main element');
  return { html: renderToStaticMarkup(main), tree };
}

function* elements(node: unknown): Generator<ReactElement> {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
    return;
  }
  if (!isValidElement(node)) return;
  yield node;
  const props: unknown = node.props;
  if (props !== null && typeof props === 'object' && 'children' in props) yield* elements((props as { children?: unknown }).children);
}

/** Every anchor's address and prefetch setting, with HTML entities undone. */
function anchors(html: string): { href: string; prefetch: string; text: string }[] {
  return [...html.matchAll(/<a href="([^"]*)"(?: class="[^"]*")? data-prefetch="([^"]*)">([^<]*)</g)].map((match) => ({
    href: (match[1] ?? '').replaceAll('&amp;', '&'),
    prefetch: match[2] ?? '',
    text: match[3] ?? '',
  }));
}

/** Each listed plan's article: its DOM id and the HTML up to the next article. */
function articles(html: string): { id: string; html: string }[] {
  return html
    .split('<article id=')
    .slice(1)
    .map((chunk) => ({ id: /^"([^"]+)"/.exec(chunk)?.[1] ?? '', html: `id=${chunk}` }));
}

let calls: Call[] = [];
beforeEach(() => {
  calls = [];
});

test('the roadmap sits under the project’s tabs instead of a breadcrumb', async () => {
  state.app = backend({}, []);
  const { tree } = await render({});
  // The tabs are in the frame around the page, so the whole route is rendered here.
  const html = renderToStaticMarkup(tree);
  assert.match(html, /aria-label="Project sections"/);
  assert.doesNotMatch(html, /aria-label="Breadcrumb"/);
});

test('the route reads headers once and one bounded page per listed plan, with that plan’s own cursor', async () => {
  state.app = backend({ 'K-1000-50': 50, 'K-120-50': 50 }, calls);
  const { html } = await render({
    cursor: 'H',
    'taskCursor.tpub_1000': 'K-1000-50',
    'taskCursor.tpub_120': 'K-120-50',
    'taskCursor.tpub_small': ['dup-1', 'dup-2'],
    'taskCursor.tpub_unknown': 'never-used',
  });
  assert.deepEqual(
    calls.map((call) => [call.method, ...call.args]),
    [
      ['getPublicProject', 'demo', null],
      ['listPublishedTaskPlanHeaders', 'demo', null, { cursor: 'H' }],
      ['getProjectProgress', 'demo', null],
      ['getProjectRoadmap', 'demo', null],
      ['getPublishedTaskPlanTaskPage', 'demo', 'tpub_1000', null, { pageSize: 50, cursor: 'K-1000-50' }],
      ['getPublishedTaskPlanTaskPage', 'demo', 'tpub_120', null, { pageSize: 50, cursor: 'K-120-50' }],
      ['getPublishedTaskPlanTaskPage', 'demo', 'tpub_small', null, { pageSize: 50 }],
    ],
  );
  assert.ok(!html.includes('never-used') && !html.includes('tpub_unknown'), 'an entry for an unlisted plan is dropped');
  assert.ok(!html.includes('dup-1') && !html.includes('dup-2'), 'a duplicated entry is never guessed');
  // Each plan shows its own page: absolute ordinals and ranges, the plan title as the proposal link, and its recorded hash.
  assert.ok(html.includes('51–100 / 1000') && html.includes('51–100 / 120'), 'both paged plans print their absolute range');
  assert.ok(frozenRecords(html).some(record => record.summary.startsWith('51. Frozen title 51<span')) && !frozenRecords(html).some(record => record.summary.startsWith('1. Frozen title 1<span')), 'paged plans print backend positions');
  assert.ok(frozenRecords(html).some(record => record.summary.startsWith('1. Small first task<span')) && frozenRecords(html).some(record => record.summary.startsWith('3. Small third task<span')), 'the whole small plan prints');
  for (const hash of ['hash-tpub_1000', 'hash-tpub_120', 'hash-small']) assert.ok(html.includes(hash), `${hash} prints`);
  assert.ok(html.includes('Depends on: Frozen title 50.'), 'off-page prerequisite prints its frozen title');
  assert.ok(html.includes(`Published ${new Date(UNUSED_NUMBER).toISOString().slice(0, 10)} · Wave numbering belongs to this plan.`), 'publication date prints from the header');
  assert.ok(!html.includes(UNUSED) && !html.includes(String(UNUSED_NUMBER)), 'no unrendered backend field reaches the HTML');
  assert.ok(html.includes('Older plans') && !html.includes('That page no longer matches'), 'header pagination stays and no header reset is claimed');

  // The plain-language quest lines above the folded plans are new links that never prefetch,
  // so a wave list of fifty quests does not prefetch fifty task pages; every other link keeps its rule.
  const fold = html.indexOf('id="published-plans"');
  assert.ok(fold > 0, 'the technical plans follow the human roadmap');
  for (const link of anchors(html.slice(0, fold)))
    assert.equal(link.prefetch, link.href.startsWith('/projects/demo/quests/') || link.href.includes('plans=1') ? 'false' : 'default', `${link.text} (${link.href}) human roadmap prefetch`);
  assert.ok(!html.slice(0, fold).includes('Frozen title 51'), 'a plan paged in the technical list adds no later quests to the human list');
  const links = anchors(html.slice(fold));
  const byText = (text: string) => links.filter((link) => link.text === text);
  assert.deepEqual(
    byText('Next').map((link) => link.href),
    [
      `${BASE}?cursor=H&taskCursor.tpub_1000=${encodeURIComponent('tpub_1000:100')}&taskCursor.tpub_120=K-120-50#plan-tpub_1000`,
      `${BASE}?cursor=H&taskCursor.tpub_1000=K-1000-50&taskCursor.tpub_120=${encodeURIComponent('tpub_120:100')}#plan-tpub_120`,
    ],
    'Next moves only its own plan, keeps the header cursor and the other plan, and lands on its own article',
  );
  assert.deepEqual(
    byText('First').map((link) => link.href),
    [
      `${BASE}?cursor=H&taskCursor.tpub_120=K-120-50#plan-tpub_1000`,
      `${BASE}?cursor=H&taskCursor.tpub_1000=K-1000-50#plan-tpub_120`,
      `${BASE}?cursor=H&taskCursor.tpub_1000=K-1000-50&taskCursor.tpub_120=K-120-50#plan-tpub_small`,
    ],
    'First clears only its own plan and lands on its own article; the small plan offers First because its duplicated cursor was reset',
  );
  // Each listed plan is a focusable fragment target, and every First/Next link inside it names exactly that article.
  for (const id of ['tpub_1000', 'tpub_120', 'tpub_small']) {
    assert.equal(html.split(`<article id="plan-${id}" tabindex="-1"`).length, 2, `one focusable article for ${id}`);
  }
  // The fragment target scrolls below the sticky 64px site header: a 5rem scroll margin (70px at the app's 14px root font) on the article itself.
  for (const article of articles(html)) {
    const classes = /^id="[^"]+" tabindex="-1" class="([^"]*)"/.exec(article.html)?.[1]?.split(' ') ?? [];
    assert.ok(classes.includes('scroll-mt-20'), `${article.id} keeps its heading clear of the sticky header`);
  }
  for (const article of articles(html)) {
    for (const link of anchors(article.html).filter((entry) => entry.text === 'Next' || entry.text === 'First')) {
      assert.equal(link.href.slice(link.href.indexOf('#')), `#${article.id}`, `${link.text} inside ${article.id} targets its own article`);
    }
  }
  assert.ok(links.filter((link) => link.href.includes('#')).every((link) => link.text === 'Next' || link.text === 'First'), 'only task-page links carry a fragment');
  assert.ok(!html.includes('1–3 / 3'), 'a plan of at most one page prints no range');
  assert.deepEqual(byText('Older plans').map((link) => link.href), [`${BASE}?cursor=H2`]);
  assert.deepEqual(byText('Latest plans').map((link) => link.href), [`${BASE}?plans=1`]);
  assert.deepEqual(links.filter((link) => link.href.startsWith('/p/demo/proposals/')), [], 'polls have no page to link to');
  for (const title of ['Chained 1000', 'Chained 120', 'Small plan']) assert.ok(html.includes(title), `${title} is still named`);
  // Paging and header paging links never prefetch; the brief links keep their existing behaviour.
  for (const link of links) {
    const speculative = link.href.includes('taskCursor.') || link.href.includes('?cursor=') || link.href.startsWith(`${BASE}?plans=1`);
    if (speculative) assert.equal(link.prefetch, 'false', `${link.text} (${link.href}) must not prefetch`);
    else assert.equal(link.prefetch, 'default', `${link.text} (${link.href}) keeps its existing prefetch behaviour`);
  }
  assert.ok(links.some((link) => link.href === '/projects/demo/quests/small-1'), 'published brief links are present');
});

test('a plan of at most one page gets no task navigation, and a reset header cursor is not repeated in links', async () => {
  state.app = backend({}, calls, { plans: [headerOf(small), headerOf(thousand)], nextCursor: null, reset: true });
  const { html } = await render({ cursor: 'stale' });
  assert.deepEqual(calls.map((call) => call.method), ['getPublicProject', 'listPublishedTaskPlanHeaders', 'getProjectProgress', 'getProjectRoadmap', 'getPublishedTaskPlanTaskPage', 'getPublishedTaskPlanTaskPage']);
  assert.ok(html.includes('That page no longer matches this roadmap. Showing the latest published plans.'), 'the existing header reset notice stays');
  const links = anchors(html);
  assert.deepEqual(links.filter((link) => link.text === 'First'), [], 'no plan offers First on its first page');
  assert.deepEqual(
    links.filter((link) => link.text === 'Next').map((link) => link.href),
    [`${BASE}?taskCursor.tpub_1000=${encodeURIComponent('tpub_1000:50')}#plan-tpub_1000`],
    'only the large plan offers Next, and the rejected header cursor is dropped',
  );
  assert.ok(html.includes('<article id="plan-tpub_small" tabindex="-1"'), 'a whole plan is still a focusable target for its neighbours’ context');
  assert.ok(!html.includes('aria-label="Task pages"') || html.indexOf('aria-label="Task pages"') > html.indexOf('hash-small'), 'the small plan has no task-page navigation');
  assert.ok(html.includes('1–50 / 1000') && !html.includes('1–3 / 3'));
});

test('without a plan or task cursor the page reads the longest quest list and only links to the technical plans', async () => {
  state.app = backend({}, calls, { plans: [headerOf(small), headerOf(thousand)], nextCursor: null, reset: false });
  const { html } = await render({});
  assert.deepEqual(
    calls.filter((call) => call.method === 'getPublishedTaskPlanTaskPage').map((call) => call.args[3]),
    [{ pageSize: 100 }, { pageSize: 100 }],
  );
  assert.ok(!html.includes('id="published-plans"') && frozenRecords(html).length === 0, 'no frozen instructions render');
  assert.ok(html.includes(`href="${BASE}?plans=1#published-plans"`), 'the technical plans are one link away');
  const plans = await render({ plans: '1' });
  assert.ok(plans.html.includes('id="published-plans"') && frozenRecords(plans.html).length > 0, 'plans=1 renders them');
});

test('a task cursor the backend rejects resets only that plan and is not repeated in any link', async () => {
  state.app = backend({ 'K-120-50': 50 }, calls);
  const { html } = await render({ 'taskCursor.tpub_1000': 'foreign-or-terminal', 'taskCursor.tpub_120': 'K-120-50' });
  // getPublishedTaskPlanTaskPage(projectSlug, publicationId, viewerId, input): the input is the fourth argument.
  const pageCalls = calls.filter((call) => call.method === 'getPublishedTaskPlanTaskPage').map((call) => call.args[3]);
  assert.deepEqual(pageCalls, [{ pageSize: 50, cursor: 'foreign-or-terminal' }, { pageSize: 50, cursor: 'K-120-50' }, { pageSize: 50 }]);
  assert.ok(!html.includes('foreign-or-terminal'), 'a rejected cursor never travels on');
  const links = anchors(html);
  assert.deepEqual(
    links.filter((link) => link.text === 'First').map((link) => link.href),
    [`${BASE}?taskCursor.tpub_120=K-120-50#plan-tpub_1000`, `${BASE}?plans=1#plan-tpub_120`],
    'the reset plan offers First (its cursor gone, the other kept); the other plan offers First too; each lands on its own article',
  );
  assert.deepEqual(
    links.filter((link) => link.text === 'Next').map((link) => link.href),
    [`${BASE}?taskCursor.tpub_1000=${encodeURIComponent('tpub_1000:50')}&taskCursor.tpub_120=K-120-50#plan-tpub_1000`, `${BASE}?taskCursor.tpub_120=${encodeURIComponent('tpub_120:100')}#plan-tpub_120`],
  );
  assert.ok(html.includes('1–50 / 1000') && html.includes('51–100 / 120'), 'the reset plan shows its first page, the other its second');
});

test('no published plan prints the existing empty message and reads no task page', async () => {
  state.app = backend({}, calls, { plans: [], nextCursor: null });
  const { html } = await render({});
  assert.deepEqual(calls.map((call) => call.method), ['getPublicProject', 'listPublishedTaskPlanHeaders', 'getProjectProgress', 'getProjectRoadmap']);
  assert.ok(html.includes('No waves yet.'));
  assert.ok(!html.includes('<article'), 'nothing is presented as a plan');
});

test('a failed page read fails the route; it is never shown as an empty or finished plan', async () => {
  const database = backend({}, calls);
  state.app = spyApp(
    {
      getPublicProject: (...args: never[]) => database.getPublicProject(...(args as [string, null])),
      getProjectProgress: (...args: never[]) => database.getProjectProgress(...(args as [string, null])),
      getProjectRoadmap: (...args: never[]) => database.getProjectRoadmap(...(args as [string, null])),
      listPublishedTaskPlanHeaders: (...args: never[]) => database.listPublishedTaskPlanHeaders(...(args as [string, null])),
      getPublishedTaskPlanTaskPage: async (_slug: string, publicationId: string) => {
        if (publicationId === 'tpub_120') throw new Error('database unavailable');
        return pageOf(plans[publicationId] ?? small, 0, 50);
      },
    },
    calls,
  );
  await assert.rejects(render({}), /database unavailable/);
  // A publication that became unreadable (removed membership, unpublished, foreign) is a not-found, not an empty plan.
  calls = [];
  state.app = spyApp(
    {
      getPublicProject: (...args: never[]) => database.getPublicProject(...(args as [string, null])),
      getProjectProgress: (...args: never[]) => database.getProjectProgress(...(args as [string, null])),
      getProjectRoadmap: (...args: never[]) => database.getProjectRoadmap(...(args as [string, null])),
      listPublishedTaskPlanHeaders: (...args: never[]) => database.listPublishedTaskPlanHeaders(...(args as [string, null])),
      getPublishedTaskPlanTaskPage: async () => {
        throw new DomainError('FORBIDDEN', 'Task publication not found');
      },
    },
    calls,
  );
  await assert.rejects(render({}), (error: unknown) => {
    const digest = error !== null && typeof error === 'object' && 'digest' in error ? String(error.digest) : '';
    const message = error instanceof Error ? error.message : '';
    return /NOT_FOUND|404/.test(`${digest} ${message}`);
  });
});

test('a full-getter fallback is impossible: the spy rejects the full list and getter', async () => {
  state.app = backend({}, calls);
  const app = state.app as AppContract;
  assert.throws(() => app.listPublishedTaskPlans('demo', null), /full publication list/);
  assert.throws(() => app.getTaskPublication('demo', 'tpub_1000', null), /full publication getter/);
  calls.length = 0;
  await render({});
  assert.equal(calls.length, 7, 'project, headers, progress, roadmap and one page per listed plan');
  assert.ok(calls.every((call) => ['getPublicProject', 'listPublishedTaskPlanHeaders', 'getProjectProgress', 'getProjectRoadmap', 'getPublishedTaskPlanTaskPage'].includes(call.method)));
});
