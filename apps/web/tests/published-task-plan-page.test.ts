import { afterAll, beforeAll, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { taskPlanDisplay } from '../lib/task-plan-display';
import {
  publishedPlanPageGroups,
  publishedPlanPageIsPaged,
  publishedPlanPageLinks,
  publishedPlanPageTitle,
  publishedTaskPlanPageDisplay,
  readRoadmapTaskCursor,
  roadmapHref,
  roadmapPlanFragment,
  type PublishedPlanPageDisplay,
} from '../lib/published-task-plan-page';
import { PublishedTaskPlanPage } from '../components/tanduna/PublishedTaskPlanPage';
import { PublishedTaskPlanPageView } from '../components/tanduna/PublishedTaskPlanPageView';
import { TaskPublicationPlanView } from '../components/tanduna/TaskPublicationPlanView';
import { UNUSED, UNUSED_NUMBER, frozenRecords, legacy, pageOf, planningRequirements, planningSourceEvidence, small, thousand, twoHundred, waved } from './published-task-plan-page-fixtures';

/*
 * The bounded page consumer. Fixtures are whole frozen publications sliced into
 * backend task pages exactly as the file backend does. The tests check that the
 * page projection is closed and version-safe, that a plan of at most one page
 * preserves every frozen task body byte for byte while adding current progress, that larger plans keep
 * absolute ordinals, frozen off-page titles and full bodies on every page, and
 * that the query and link rules keep each listed plan's cursor independent.
 */

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

/** Marker for a render with the project slug prop genuinely omitted, not passed as undefined. */
const NO_SLUG = Symbol('no project slug');

function view(plan: PublishedPlanPageDisplay, links: { nextHref?: string | null; firstHref?: string | null } = {}, projectSlug: string | typeof NO_SLUG = 'demo'): string {
  return renderToStaticMarkup(
    createElement(PublishedTaskPlanPageView, {
      plan,
      optionLabel: 'Option label',
      nextHref: links.nextHref ?? null,
      firstHref: links.firstHref ?? null,
      ...(projectSlug === NO_SLUG ? {} : { projectSlug }),
    }),
  );
}

function assertNoSentinel(serialized: string, where: string) {
  assert.ok(!serialized.includes(UNUSED), `${where} must not contain an unused backend field`);
  assert.ok(!serialized.includes(String(UNUSED_NUMBER)), `${where} must not contain an unused backend timestamp`);
}

/* ---- Projection ---- */

test('the page fixtures carry the sentinels the projection must drop', () => {
  for (const item of [small, legacy, waved]) {
    const raw = JSON.stringify(pageOf(item, 0, 50));
    for (const marker of ['PROJECT_ID', 'REVISION_ID']) assert.ok(raw.includes(`${UNUSED}${marker}`), `page lacks ${marker}`);
    assert.ok(raw.includes(String(UNUSED_NUMBER)), 'page lacks the numeric sentinel');
    assert.ok(raw.includes(`prp_${item.id}`), 'page carries the proposal id the plan view must not print');
  }
});

test('projection is closed and discriminated by version, and drops every unrendered field', () => {
  const page3 = publishedTaskPlanPageDisplay(pageOf(small, 0, 50));
  const page1 = publishedTaskPlanPageDisplay(pageOf(legacy, 0, 50));
  const page2 = publishedTaskPlanPageDisplay(pageOf(waved, 0, 50));
  for (const page of [page1, page2, page3]) {
    assert.deepEqual(Object.keys(page).sort(), ['currentTasks', 'optionKey', 'page', 'progress', 'references', 'review', 'snapshot', 'snapshotHash', 'taskCount', 'unassignedProgress', 'waveProgress']);
    assert.deepEqual(Object.keys(page.page).sort(), ['first', 'last', 'nextCursor', 'reset']);
    assert.deepEqual(Object.keys(page.review).sort(), ['findings', 'limitations', 'selfReviewModel', 'summary']);
    for (const finding of page.review.findings) assert.deepEqual(Object.keys(finding).sort(), ['detail', 'severity', 'taskId']);
    for (const reference of page.references) assert.deepEqual(Object.keys(reference).sort(), ['position', 'taskId', 'title']);
    for (const item of page.snapshot.tasks) assert.deepEqual(Object.keys(item).sort(), ['position', 'task']);
    const serialized = JSON.stringify(page);
    assertNoSentinel(serialized, 'page display');
    assert.ok(!serialized.includes('prp_') && !serialized.includes('tpub_'), 'no publication or proposal id in the page display');
    assert.deepEqual(JSON.parse(serialized), page, 'page display is plain serializable data');
  }
  assert.equal(page1.snapshot.schemaVersion, 1);
  assert.deepEqual(Object.keys(page1.snapshot).sort(), ['schemaVersion', 'tasks']);
  for (const { task } of page1.snapshot.tasks) assert.deepEqual(Object.keys(task).sort(), ['dependsOnTaskIds', 'fields', 'modelRequirement', 'revision', 'taskId']);
  assert.equal(page2.snapshot.schemaVersion, 2);
  assert.deepEqual(Object.keys(page2.snapshot).sort(), ['schemaVersion', 'tasks', 'waves']);
  for (const { task } of page2.snapshot.tasks) assert.deepEqual(Object.keys(task).sort(), ['dependsOnTaskIds', 'fields', 'modelRequirement', 'revision', 'taskId', 'waveId']);
  assert.equal(page3.snapshot.schemaVersion, 3);
  if (page3.snapshot.schemaVersion !== 3) return;
  for (const { task } of page3.snapshot.tasks) assert.deepEqual(Object.keys(task).sort(), ['dependsOnTaskIds', 'fields', 'modelRequirement', 'planningRequirements', 'planningSourceEvidence', 'revision', 'taskId', 'waveId']);
  assert.deepEqual(page3.snapshot.tasks[0]?.task.planningRequirements, planningRequirements);
  assert.deepEqual(page3.snapshot.tasks[0]?.task.planningSourceEvidence, planningSourceEvidence);
  assert.equal(page3.snapshotHash, 'hash-small');
  assert.equal(page3.taskCount, 3);
  assert.deepEqual(page3.page, { first: 1, last: 3, nextCursor: null, reset: false });
  assert.deepEqual(page3.review, {
    summary: 'Plan text is clear enough to publish.',
    findings: [
      { taskId: 'small-2', severity: 'advisory', detail: 'Name the exact command output expected.' },
      { taskId: null, severity: 'advisory', detail: 'Consider naming the release branch.' },
    ],
    limitations: ['Textual screening only.'],
    selfReviewModel: null,
  });
});

test('projection refuses a page whose items do not match the header version or whose ordinals are not absolute', () => {
  const page = pageOf(small, 0, 50);
  const legacyItem = pageOf(legacy, 0, 50).tasks[0];
  assert.ok(legacyItem);
  assert.throws(() => publishedTaskPlanPageDisplay({ ...page, tasks: [{ position: 1, task: legacyItem.task }] }), /version 3 item/);
  assert.throws(() => publishedTaskPlanPageDisplay({ ...pageOf(waved, 0, 50), tasks: [{ position: 1, task: legacyItem.task }] }), /version 2 item/);
  assert.throws(() => publishedTaskPlanPageDisplay({ ...page, tasks: [] }), /no task/);
  const [first, second, third] = page.tasks;
  assert.ok(first && second && third);
  assert.throws(() => publishedTaskPlanPageDisplay({ ...page, tasks: [first, third] }), /position 3 after 1/);
  assert.throws(() => publishedTaskPlanPageDisplay({ ...page, tasks: [{ position: 0, task: first.task }] }), /position 0/);
  assert.throws(() => publishedTaskPlanPageDisplay({ ...page, tasks: [{ position: 4, task: first.task }] }), /position 4/);
});

test('projection copies rather than aliases the backend page', () => {
  const page = pageOf(waved, 0, 50);
  const display = publishedTaskPlanPageDisplay(page);
  const source = page.tasks[0]?.task;
  const projected = display.snapshot.tasks[0]?.task;
  assert.ok(source && projected);
  assert.notEqual(projected.fields.allowedPaths, source.fields.allowedPaths);
  assert.notEqual(projected.dependsOnTaskIds, source.dependsOnTaskIds);
  assert.notEqual(display.review.limitations, page.display.review.limitations);
  assert.notEqual(display.references, page.references);
  page.display.review.limitations.push('added later');
  page.references.push({ taskId: 'x', title: 'later', position: 9 });
  assert.deepEqual(display.review.limitations, ['Textual screening only.']);
  assert.equal(display.references.length, 1);
});

/* ---- Semantic equivalence for plans of at most one page ---- */

test('a plan of at most one page preserves every frozen record and review while adding current progress, with no task navigation', () => {
  for (const item of [small, legacy, waved]) {
    const full = renderToStaticMarkup(createElement(TaskPublicationPlanView, { plan: taskPlanDisplay(item), optionLabel: 'Option label', projectSlug: 'demo' }));
    const page = publishedTaskPlanPageDisplay(pageOf(item, 0, 50));
    assert.equal(publishedPlanPageIsPaged(page), false);
    const bounded = view(page);
    const original = frozenRecords(full);
    const current = frozenRecords(bounded);
    assert.equal(current.length, item.request.snapshot.tasks.length);
    assert.deepEqual(current.map(record => record.body), original.map(record => record.body), 'all frozen instructions, criteria, skills and requirements remain byte identical');
    assert.deepEqual(current.map(record => record.summary.split('<span class="ml-2 inline-flex align-middle">')[0]), original.map(record => record.summary), 'exact frozen title and ordinal precede additive status');
    assert.ok(current.every(record => record.summary.includes('Current status: ') && record.summary.includes('>Backlog</span>')));
    const reviewStart = full.indexOf('<p class="text-sm">Review summary:');
    const reviewEnd = full.indexOf('<section class="min-w-0 space-y-3">', reviewStart);
    assert.ok(reviewStart >= 0 && reviewEnd > reviewStart);
    assert.ok(bounded.includes(full.slice(reviewStart, reviewEnd)), 'all recorded review fields remain byte identical');
    assert.ok(!bounded.includes('>Next<') && !bounded.includes('>First<'), 'no task-page links for a whole plan');
    assert.ok(!bounded.includes('aria-label="Task pages"'), 'no task-page navigation for a whole plan');
    assert.ok(!/\d+–\d+ \/ \d+/.test(bounded), 'no range text for a whole plan');
    assert.equal(bounded, view(JSON.parse(JSON.stringify(page)) as PublishedPlanPageDisplay), 'HTML differs after serialization');
    assertNoSentinel(bounded, `${item.id}: HTML`);
    assert.ok(bounded.includes(item.request.snapshotHash), 'the actual snapshot hash prints');
  }
  const withoutSlug = view(publishedTaskPlanPageDisplay(pageOf(small, 0, 50)), {}, NO_SLUG);
  assert.ok(!withoutSlug.includes('/projects/'), 'no project slug means no task brief links');
  assert.ok(!withoutSlug.includes('Open quest brief'), 'no project slug means no brief link text either');
  assert.ok(view(publishedTaskPlanPageDisplay(pageOf(small, 0, 50))).includes('href="/projects/demo/quests/small-3"'), 'published brief links stay');
});

test('server wrapper hands the client view only the display projection and the computed links', () => {
  const element = PublishedTaskPlanPage({
    page: pageOf(small, 0, 50),
    optionLabel: 'Option label',
    projectSlug: 'demo',
    navigation: { base: '/projects/demo/roadmap', headerCursor: null, plans: [{ publicationId: 'tpub_small', cursor: null }], reset: false },
  });
  assert.equal(element.type, PublishedTaskPlanPageView);
  const props: unknown = element.props;
  assert.ok(props !== null && typeof props === 'object');
  assert.deepEqual(Object.keys(props as object).sort(), ['firstHref', 'nextHref', 'optionLabel', 'plan', 'projectSlug']);
  const typed = props as { plan: PublishedPlanPageDisplay; nextHref: string | null; firstHref: string | null };
  assert.deepEqual(typed.plan, publishedTaskPlanPageDisplay(pageOf(small, 0, 50)));
  assert.equal(typed.nextHref, null);
  assert.equal(typed.firstHref, null);
  assertNoSentinel(JSON.stringify(props), 'client props');
  const paged = PublishedTaskPlanPage({
    page: pageOf(thousand, 50, 50),
    optionLabel: 'Option label',
    navigation: { base: '/projects/demo/roadmap', headerCursor: 'H', plans: [{ publicationId: 'tpub_1000', cursor: 'K' }, { publicationId: 'tpub_other', cursor: 'O' }], reset: false },
  });
  const pagedProps = paged.props as { nextHref: string | null; firstHref: string | null; projectSlug?: string };
  assert.equal(pagedProps.nextHref, `/projects/demo/roadmap?cursor=H&taskCursor.tpub_1000=${encodeURIComponent('tpub_1000:100')}&taskCursor.tpub_other=O#plan-tpub_1000`);
  assert.equal(pagedProps.firstHref, '/projects/demo/roadmap?cursor=H&taskCursor.tpub_other=O#plan-tpub_1000');
  assert.ok(!('projectSlug' in pagedProps), 'an absent project slug is not passed as undefined');
});

/* ---- Large plans: ordinals, references, bodies ---- */

test('every page of a 1000-task and a 200-task plan keeps absolute ordinals, frozen off-page titles and each task once', () => {
  for (const item of [thousand, twoHundred]) {
    const count = item.request.snapshot.tasks.length;
    const seen: string[] = [];
    const ordinals: number[] = [];
    let start = 0;
    let pages = 0;
    for (;;) {
      const page = publishedTaskPlanPageDisplay(pageOf(item, start, 50));
      pages += 1;
      assert.equal(page.taskCount, count);
      assert.equal(publishedPlanPageIsPaged(page), true);
      const html = view(page, { nextHref: page.page.nextCursor ? '/next' : null, firstHref: start ? '/first' : null });
      assert.ok(html.includes(`<span class="td-group-count">${count}</span>`), 'count chip shows the whole plan');
      assert.ok(html.includes(`${page.page.first}–${page.page.last} / ${count}`), 'absolute range prints');
      for (const { position, task } of page.snapshot.tasks) {
        seen.push(task.taskId);
        ordinals.push(position);
        assert.ok(frozenRecords(html).some(record => record.summary.startsWith(`${position}. Frozen title ${position}<span class="ml-2 inline-flex align-middle">`)), `ordinal ${position} prints from the backend position`);
      }
      const firstItem = page.snapshot.tasks[0];
      assert.ok(firstItem);
      if (start > 0) {
        assert.ok(!html.includes('>1. Frozen title'), 'later pages never restart local numbering');
        // The first task of a later page depends on the last task of the previous page, which is not on this page.
        const previous = `${item.id}-task-${start}`;
        assert.deepEqual(firstItem.task.dependsOnTaskIds, [previous]);
        assert.ok(!page.snapshot.tasks.some((entry) => entry.task.taskId === previous), 'prerequisite is off page');
        assert.equal(publishedPlanPageTitle(page, previous), `Frozen title ${start}`);
        assert.ok(html.includes(`Depends on: Frozen title ${start}.`), 'off-page prerequisite prints its frozen title');
        assert.ok(html.includes('>First<'), 'a later page offers First');
      } else {
        assert.ok(!html.includes('>First<'), 'the first page does not offer First');
      }
      // The finding names the last task of the plan, off page everywhere but the last page.
      assert.ok(html.includes(`Suggestion · Frozen title ${count}: Last task finding.`), 'finding label uses the frozen reference title');
      assert.ok(page.references.every((reference) => reference.title === `Frozen title ${reference.position}`), 'references carry frozen titles at absolute positions');
      const wanted = new Set([...page.snapshot.tasks.flatMap((entry) => entry.task.dependsOnTaskIds), `${item.id}-task-${count}`]);
      assert.deepEqual(new Set(page.references.map((reference) => reference.taskId)), wanted, 'references are exactly the wanted ids');
      if (page.page.nextCursor === null) {
        assert.ok(!html.includes('>Next<'), 'the last page does not offer Next');
        break;
      }
      assert.ok(html.includes('>Next<'), 'a page with a next cursor offers Next');
      start = page.page.last;
    }
    assert.equal(pages, count / 50);
    assert.deepEqual(ordinals, Array.from({ length: count }, (_, index) => index + 1));
    assert.equal(new Set(seen).size, count);
    assert.deepEqual(seen, item.request.snapshot.tasks.map((task) => task.taskId));
  }
});

test('a wave that crosses pages keeps its original number and name; waves absent from a page are not shown', () => {
  // 250 tasks per wave: page 5 (201–250) ends wave 1, page 6 (251–300) starts wave 2.
  const page5 = publishedTaskPlanPageDisplay(pageOf(thousand, 200, 50));
  const page6 = publishedTaskPlanPageDisplay(pageOf(thousand, 250, 50));
  const page20 = publishedTaskPlanPageDisplay(pageOf(thousand, 950, 50));
  assert.deepEqual(publishedPlanPageGroups(page5.snapshot).map((group) => group.label), ['Wave 1: Quarter 1']);
  assert.deepEqual(publishedPlanPageGroups(page6.snapshot).map((group) => group.label), ['Wave 2: Quarter 2']);
  assert.deepEqual(publishedPlanPageGroups(page20.snapshot).map((group) => group.label), ['Wave 4: Quarter 4']);
  const html6 = view(page6);
  assert.ok(html6.includes('Wave 2: Quarter 2') && !html6.includes('Wave 1: Quarter 1') && !html6.includes('>Unassigned<'), 'page 6 prints only wave 2');
  // A page spanning two waves prints both headings, in frozen order, with the page's tasks under each.
  const straddle = publishedTaskPlanPageDisplay(pageOf(thousand, 240, 50));
  const groups = publishedPlanPageGroups(straddle.snapshot);
  assert.deepEqual(groups.map((group) => [group.label, group.tasks.length]), [['Wave 1: Quarter 1', 10], ['Wave 2: Quarter 2', 40]]);
  assert.deepEqual(groups[0]?.tasks.map((entry) => entry.position), Array.from({ length: 10 }, (_, index) => 241 + index));
  const straddleHtml = view(straddle);
  assert.ok(straddleHtml.indexOf('Wave 1: Quarter 1') < straddleHtml.indexOf('>250. Frozen title 250<') && straddleHtml.indexOf('>250. Frozen title 250<') < straddleHtml.indexOf('Wave 2: Quarter 2'), 'headings and tasks keep frozen order');
  // Version 1 keeps its legacy label; version 2 with an unassigned tail keeps the trailing group.
  assert.deepEqual(publishedPlanPageGroups(publishedTaskPlanPageDisplay(pageOf(legacy, 0, 50)).snapshot).map((group) => group.label), ['Unassigned — no wave was recorded.']);
  assert.deepEqual(publishedPlanPageGroups(publishedTaskPlanPageDisplay(pageOf(waved, 0, 50)).snapshot).map((group) => group.label), ['Wave 1: Foundations', 'Wave 2: Follow through', 'Unassigned']);
});

test('full saved bodies and a long review summary reach the reader unshortened, with exact text in the props', () => {
  const page = publishedTaskPlanPageDisplay(pageOf(thousand, 950, 50));
  const long = page.snapshot.tasks.find((entry) => entry.position === 999);
  const source = thousand.request.snapshot.tasks[998];
  assert.ok(long && source);
  assert.equal(long.task.fields.body, source.fields.body, 'props carry the exact saved body, CRLF included');
  assert.ok(long.task.fields.body.includes('\r\n'), 'fixture body really uses CRLF');
  const html = view(page);
  for (let paragraph = 1; paragraph <= 80; paragraph += 1) assert.ok(html.includes(`token body${paragraph}x.`), `paragraph ${paragraph} of the body prints`);
  assert.ok(html.includes('Paragraph 80 of the frozen instructions'), 'the last paragraph prints; nothing was summarised');
  const summary = page.review.summary;
  assert.equal(summary, thousand.review.status === 'PASSED' ? thousand.review.summary : '');
  assert.ok(summary.length > 30_000, 'fixture summary exceeds 30 KB');
  assert.ok(html.includes(`Review summary: ${summary}</p>`), 'the whole summary prints');
  assert.ok(html.includes('hash-tpub_1000'), 'the actual snapshot hash prints');
});

test('dependency titles keep their saved order, fall back to the exact id, and come only from the frozen references or page', () => {
  const page = pageOf(small, 0, 50);
  const display = publishedTaskPlanPageDisplay(page);
  const html = view(display);
  assert.ok(html.includes('Depends on: Small second task, Small first task.'), 'original per-task dependency order is kept');
  assert.ok(html.includes('Suggestion · Small second task: Name the exact command output expected.'), 'finding labelled with the frozen title');
  assert.ok(html.includes('Suggestion: Consider naming the release branch.'), 'finding without a task keeps no label');
  // A reference title wins over a page-local title; a missing reference prints the id and invents nothing.
  const renamed = publishedTaskPlanPageDisplay({ ...page, references: [{ taskId: 'small-1', title: 'Reference title wins', position: 1 }] });
  assert.equal(publishedPlanPageTitle(renamed, 'small-1'), 'Reference title wins');
  assert.equal(publishedPlanPageTitle(renamed, 'small-2'), 'Small second task');
  assert.equal(publishedPlanPageTitle(renamed, 'small-missing'), 'small-missing');
  const later = publishedTaskPlanPageDisplay({ ...pageOf(thousand, 50, 50), references: [] });
  assert.ok(view(later).includes('Depends on: tpub_1000-task-50.'), 'an absent reference prints the exact id');
});

/* ---- Query and links ---- */

test('task cursors are read per listed plan; duplicates, over-long values and empty strings never become a guessed cursor', () => {
  const query = {
    cursor: 'header',
    'taskCursor.tpub_a': 'a-cursor',
    'taskCursor.tpub_b': ['b-1', 'b-2'],
    'taskCursor.tpub_c': '',
    'taskCursor.tpub_d': 'x'.repeat(4097),
    'taskCursor.tpub_unknown': 'never used',
  };
  assert.deepEqual(readRoadmapTaskCursor(query, 'tpub_a'), { cursor: 'a-cursor', malformed: false });
  assert.deepEqual(readRoadmapTaskCursor(query, 'tpub_b'), { cursor: null, malformed: true });
  assert.deepEqual(readRoadmapTaskCursor(query, 'tpub_c'), { cursor: null, malformed: false });
  assert.deepEqual(readRoadmapTaskCursor(query, 'tpub_d'), { cursor: null, malformed: true });
  assert.deepEqual(readRoadmapTaskCursor(query, 'tpub_e'), { cursor: null, malformed: false });
  assert.deepEqual(readRoadmapTaskCursor(query, 'constructor'), { cursor: null, malformed: false });
  assert.deepEqual(readRoadmapTaskCursor({}, 'tpub_a'), { cursor: null, malformed: false });
});

test('roadmap links keep the header cursor and the other listed plans, and change only the plan being paged', () => {
  const base = '/projects/demo/roadmap';
  const plans = [
    { publicationId: 'tpub_a', cursor: 'a-51' },
    { publicationId: 'tpub_b', cursor: null },
    { publicationId: 'tpub_c', cursor: 'c-101' },
  ];
  // A technical-list link with no cursor left keeps the list open.
  assert.equal(roadmapHref(base, null, [{ publicationId: 'tpub_b', cursor: null }]), `${base}?plans=1`);
  assert.equal(roadmapHref(base, 'H', plans), `${base}?cursor=H&taskCursor.tpub_a=a-51&taskCursor.tpub_c=c-101`);
  assert.ok(!roadmapHref(base, 'H', plans).includes('#'), 'a plain roadmap address (header paging) carries no fragment');
  // Each plan's own links end in that plan's fragment, derived from the publication id already in the query.
  assert.equal(roadmapPlanFragment('tpub_a'), 'plan-tpub_a');
  const pagedA = publishedTaskPlanPageDisplay(pageOf(thousand, 50, 50));
  const linksA = publishedPlanPageLinks({ base, headerCursor: 'H', plans, publicationId: 'tpub_a', display: pagedA, reset: false });
  assert.equal(linksA.nextHref, `${base}?cursor=H&taskCursor.tpub_a=${encodeURIComponent('tpub_1000:100')}&taskCursor.tpub_c=c-101#plan-tpub_a`);
  assert.equal(linksA.firstHref, `${base}?cursor=H&taskCursor.tpub_c=c-101#plan-tpub_a`);
  const linksC = publishedPlanPageLinks({ base, headerCursor: 'H', plans, publicationId: 'tpub_c', display: pagedA, reset: false });
  assert.ok(linksC.nextHref?.endsWith('#plan-tpub_c') && linksC.firstHref?.endsWith('#plan-tpub_c'), 'another plan binds its own fragment, never a sibling’s');
  assert.equal(linksC.firstHref, `${base}?cursor=H&taskCursor.tpub_a=a-51#plan-tpub_c`);
  // First page, no reset: Next only. First page after a reset: First only, with the others untouched.
  const firstA = publishedTaskPlanPageDisplay(pageOf(thousand, 0, 50));
  const fromStart = publishedPlanPageLinks({ base, headerCursor: null, plans, publicationId: 'tpub_a', display: firstA, reset: false });
  assert.equal(fromStart.firstHref, null);
  assert.equal(fromStart.nextHref, `${base}?taskCursor.tpub_a=${encodeURIComponent('tpub_1000:50')}&taskCursor.tpub_c=c-101#plan-tpub_a`);
  const afterReset = publishedPlanPageLinks({
    base,
    headerCursor: null,
    plans: [{ publicationId: 'tpub_a', cursor: null }, { publicationId: 'tpub_c', cursor: 'c-101' }],
    publicationId: 'tpub_a',
    display: publishedTaskPlanPageDisplay(pageOf(thousand, 0, 50, true)),
    reset: true,
  });
  assert.equal(afterReset.firstHref, `${base}?taskCursor.tpub_c=c-101#plan-tpub_a`);
  // Last page: First only. Whole plan: neither.
  const lastA = publishedPlanPageLinks({ base, headerCursor: 'H', plans, publicationId: 'tpub_a', display: publishedTaskPlanPageDisplay(pageOf(thousand, 950, 50)), reset: false });
  assert.equal(lastA.nextHref, null);
  assert.equal(lastA.firstHref, `${base}?cursor=H&taskCursor.tpub_c=c-101#plan-tpub_a`);
  const whole = publishedPlanPageLinks({ base, headerCursor: 'H', plans, publicationId: 'tpub_b', display: publishedTaskPlanPageDisplay(pageOf(small, 0, 50)), reset: false });
  assert.deepEqual(whole, { nextHref: null, firstHref: null });
  // A plan not in the listed set never appears in a generated address.
  assert.ok(!linksA.nextHref?.includes('tpub_unknown') && !linksA.nextHref?.includes('tpub_b'));
});

test('the view prints First and Next as plain links only when they apply', () => {
  const page = publishedTaskPlanPageDisplay(pageOf(thousand, 50, 50));
  const html = view(page, { nextHref: '/n', firstHref: '/f' });
  assert.ok(html.includes('<nav aria-label="Quest pages"'), 'task-page navigation prints when a link applies');
  assert.ok(html.includes('href="/f"') && html.includes('>First<'), 'First link prints');
  assert.ok(html.includes('href="/n"') && html.includes('>Next<'), 'Next link prints');
  assert.ok(html.indexOf('>First<') < html.indexOf('>Next<'), 'First precedes Next');
  assert.ok(html.indexOf('</nav>') < html.indexOf('Plan record'), 'links precede the frozen record');
  const nextOnly = view(page, { nextHref: '/n' });
  assert.ok(nextOnly.includes('>Next<') && !nextOnly.includes('>First<'));
  const none = view(page);
  assert.ok(!none.includes('<nav') && none.includes('51–100 / 1000'), 'range prints even when no link applies');
});

test('a quest edited after review keeps its reviewed text and shows the stamp with its current title', () => {
  const backend = pageOf(small, 0, 50);
  const [first, ...rest] = backend.currentTasks;
  const page = publishedTaskPlanPageDisplay({ ...backend, currentTasks: [{ ...first!, editedTitle: 'Current & edited title' }, ...rest] });
  const html = view(page);
  const reviewedTitle = backend.tasks[0]!.task.fields.title;
  assert.equal(html.split('Edited after review').length - 1, 1, 'only the edited quest is stamped');
  assert.ok(html.includes('Current title: <span class="break-words">Current &amp; edited title</span>'));
  assert.ok(html.includes(reviewedTitle), 'the reviewed title stays');
  assert.ok(!view(publishedTaskPlanPageDisplay(backend)).includes('Edited after review'), 'no stamp without an edit');
});

test('wave cards show the saved wave dates, as the roadmap does, and nothing when none were saved', () => {
  const page = pageOf(waved, 0, 50);
  page.plan.waves[0] = { ...page.plan.waves[0]!, startsOn: '2027-01-06', endsOn: '2027-01-19' };
  const display = publishedTaskPlanPageDisplay(page);
  assert.deepEqual(display.waveProgress.map((wave) => wave.dates), ['Jan 6 – Jan 19, 2027', null]);
  const html = view(display);
  assert.ok(html.includes('Jan 6 – Jan 19, 2027'));
  assert.equal(html.split('Jan 6 – Jan 19, 2027').length - 1, 1, 'the range prints once, on its own wave');
});
