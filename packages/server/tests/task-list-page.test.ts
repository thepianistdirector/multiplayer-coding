import { beforeAll, describe, expect, it } from 'vitest';
import type { TaskSummary } from '../src/query-types.js';
import type { ProjectTaskPage, TaskPageRequest } from '../src/task-list-page.js';
import { encodeTaskCursor, normalizeTaskPage } from '../src/task-list-page.js';
import { taskPageFields, taskPageFixture } from './helpers/task-page-fixture.js';

// This fixture has no dependencies. Derive availability from the independent, unpaged read.
function listed(task: TaskSummary) {
  const available = !task.claim && ['BACKLOG', 'READY'].includes(task.status)
    && ['PUBLISHED', 'LEGACY_UNREVIEWED'].includes(task.publication?.state ?? '');
  return { ...task, available };
}

describe('bounded task pagination', () => {
  let fixture: Awaited<ReturnType<typeof taskPageFixture>>;
  beforeAll(async () => {
    fixture = await taskPageFixture();
  });
  const load = (input: TaskPageRequest = {}, viewer: string | null = 'qa22_owner') =>
    fixture.app.listProjectTaskPage(fixture.project.slug, viewer, input);
  async function traverse(input: TaskPageRequest, viewer: string | null = 'qa22_owner') {
    const pages: ProjectTaskPage[] = [];
    let cursor: string | undefined;
    do {
      const page = await load({ ...input, cursor }, viewer);
      expect(page.tasks.length).toBeLessThanOrEqual(input.pageSize ?? 50);
      pages.push(page);
      cursor = page.page.nextCursor ?? undefined;
      expect(pages.length).toBeLessThan(100);
    } while (cursor);
    return pages;
  }

  it('lists public quests exactly as the anonymous open pages show them', async () => {
    // The public board must match what an anonymous visitor pages through: no drafts, no closed
    // tasks, the same summaries.
    const anonymousOpen = (await traverse({ view: 'open', pageSize: 100 }, null)).flatMap((page) => page.tasks);
    const quests = [];
    for (let offset = 0; offset < anonymousOpen.length; offset += 100) {
      quests.push(...(await fixture.app.searchPublicQuests({ q: '', available: false, limit: 100, offset })).quests);
    }
    const byId = <T extends { id: string }>(tasks: T[]) => [...tasks].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(quests.map((quest) => quest.task))).toEqual(byId(anonymousOpen));
    for (const quest of quests) {
      expect(quest.project).toEqual({ slug: fixture.project.slug, name: fixture.project.name, category: fixture.project.category });
    }
  });

  it('searches every open public quest, however far down the list', async () => {
    const anonymous = async (input: TaskPageRequest) => (await traverse({ ...input, pageSize: 100 }, null)).flatMap((page) => page.tasks);
    const search = (query: { q?: string; available?: boolean; offset?: number } = {}) =>
      fixture.app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0, ...query });
    const open = await anonymous({ view: 'open' });
    expect(open.length).toBeGreaterThan(500);

    // Paging reaches every quest exactly once, the unclaimed ones first.
    const seen = [];
    for (let offset = 0; offset < open.length; offset += 100) seen.push(...(await search({ offset })).quests);
    expect(seen.map((quest) => quest.task.id).sort()).toEqual(open.map((task) => task.id).sort());
    const claimed = seen.map((quest) => Number(quest.task.claim !== null));
    expect(claimed).toEqual([...claimed].sort());
    expect((await search()).total).toBe(open.length);

    // The filter applies before the bound: the last quest of a long list is still found.
    const unreached = open.at(-1)!;
    expect((await search({ q: unreached.title.toUpperCase() })).quests.map((quest) => quest.task.id)).toEqual([unreached.id]);
    // "Available" means what it means on a project's own list.
    expect((await search({ available: true })).total).toBe((await anonymous({ view: 'open', available: true })).length);
  });

  it('visits all 1,000 tasks exactly once in stable order and returns exact Previous pages', async () => {
    const pages = await traverse({ view: 'all' });
    const ids = pages.flatMap((page) => page.tasks.map((task) => task.id));
    expect(pages).toHaveLength(20);
    expect(new Set(ids).size).toBe(1000);
    expect(ids).toEqual(fixture.rows.map((task) => task.id));
    for (let i = pages.length - 1; i > 0; i--) {
      const previous = await load({ view: 'all', cursor: pages[i]!.page.previousCursor! });
      expect(previous.tasks).toEqual(pages[i - 1]!.tasks);
      expect(previous.page.previousCursor).toEqual(pages[i - 1]!.page.previousCursor);
      expect(previous.page.nextCursor).toEqual(pages[i - 1]!.page.nextCursor);
    }
    expect(pages[0]!.page.previousCursor).toBeNull();
    expect(pages.at(-1)!.page.nextCursor).toBeNull();
  });

  it('lists the newest closed tasks first, with exact Previous pages', async () => {
    const closed = fixture.rows.filter((task) => ['DONE', 'CANCELLED'].includes(task.status));
    const pages = await traverse({ view: 'closed', pageSize: 60 });
    expect(pages.flatMap((page) => page.tasks.map((task) => task.id))).toEqual(closed.map((task) => task.id).reverse());
    for (let i = pages.length - 1; i > 0; i--) {
      const previous = await load({ view: 'closed', pageSize: 60, cursor: pages[i]!.page.previousCursor! });
      expect(previous.tasks).toEqual(pages[i - 1]!.tasks);
      expect(previous.page.previousCursor).toEqual(pages[i - 1]!.page.previousCursor);
      expect(previous.page.nextCursor).toEqual(pages[i - 1]!.page.nextCursor);
    }
    expect(pages[0]!.page.previousCursor).toBeNull();
    expect(pages.at(-1)!.page.nextCursor).toBeNull();
  });

  it('starts over from a closed cursor saved while the list ran oldest first', async () => {
    const first = await load({ view: 'closed', pageSize: 60 });
    const saved = JSON.parse(Buffer.from(first.page.nextCursor!, 'base64url').toString('utf8'));
    const scope = JSON.stringify([fixture.project.id, 'closed', '', '', false, 60]);
    const cursor = Buffer.from(JSON.stringify({ ...saved, scope })).toString('base64url');
    const reset = await load({ view: 'closed', pageSize: 60, cursor });
    expect(reset.tasks).toEqual(first.tasks);
    expect(reset.page.reset).toBe(true);
  });

  it('preserves current visible TaskSummary fields and publication scope in rows and totals', async () => {
    for (const viewer of ['qa22_owner', null]) {
      const legacy = await fixture.app.listProjectTasks(fixture.project.slug, viewer);
      const pages = await traverse({ view: 'all' }, viewer);
      const orderedLegacy = [...legacy.tasks].sort((a, b) => (a.id < b.id ? -1 : 1));
      expect(pages.flatMap((page) => page.tasks)).toEqual(orderedLegacy.map(listed));
      expect(pages[0]!.totals.all).toBe(viewer ? 1000 : 900);
      expect(pages[0]!.totals.all).toBe(legacy.tasks.length);
      expect(pages[0]!.totals.open + pages[0]!.totals.closed).toBe(legacy.tasks.length);
      expect(pages[0]!.totals.ready + pages[0]!.totals.underway + pages[0]!.totals.backlog + pages[0]!.totals.unpublished).toBe(
        pages[0]!.totals.open,
      );
    }
    expect((await load({ view: 'all' })).tasks[0]!.claim?.displayName).toBe('Pagination Owner');
    expect((await load({ view: 'all' })).tasks[0]!.modelRequirement?.allowed[0]?.model).toBe(
      'fixture-model',
    );
  });

  it('filters before page bounds with matching counts for text, status, availability and each view', async () => {
    const legacy = (await fixture.app.listProjectTasks(fixture.project.slug, 'qa22_owner')).tasks;
    for (const input of [
      { q: 'Needle', pageSize: 17 },
      { view: 'closed' as const, q: 'Needle', pageSize: 17 },
      { view: 'all' as const, q: 'needLE', status: 'READY' as const, pageSize: 7 },
      { view: 'all' as const, available: true, pageSize: 11 },
      { view: 'closed' as const, available: true },
    ]) {
      const matching = legacy.filter(
        (task) =>
          (!input.q || task.title.toLowerCase().includes(input.q.toLowerCase())) &&
          (!('status' in input) || task.status === input.status) &&
          (!('available' in input) ||
            (!task.claim &&
              ['READY', 'BACKLOG'].includes(task.status) &&
              !['DRAFT', 'SUBMITTED'].includes(task.publication?.state ?? ''))),
      );
      const counts = {
        all: matching.length,
        open: matching.filter((task) => !['DONE', 'CANCELLED'].includes(task.status)).length,
        closed: matching.filter((task) => ['DONE', 'CANCELLED'].includes(task.status)).length,
      };
      const pages = await traverse(input);
      const expected = matching
        .filter(
          (task) =>
            input.view === 'all' ||
            ['DONE', 'CANCELLED'].includes(task.status) === (input.view === 'closed'),
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      if (input.view === 'closed') expected.reverse();
      expect(pages.flatMap((page) => page.tasks)).toEqual(expected.map(listed));
      for (const page of pages) {
        expect(page.filteredCounts).toEqual(counts);
        expect(page.page.total).toBe(expected.length);
        expect(page.totals).toEqual({
          all: 1000,
          open: 750,
          closed: 250,
          ready: 125,
          available: legacy.filter((task) => listed(task).available).length,
          underway: 450,
          backlog: 100,
          unpublished: 75,
        });
      }
    }
    expect((await load({ q: '100%_', view: 'all' })).tasks.map((task) => task.id)).toEqual([
      'tsk_qa22_0000',
    ]);
    expect((await load({ q: 'TSK_QA22_0999', view: 'all' })).tasks.map((task) => task.id)).toEqual([
      'tsk_qa22_0999',
    ]);
  });

  it('resets invalid, mismatched and out-of-range cursors without a phantom Previous page', async () => {
    const first = await load({ view: 'all' });
    for (const cursor of [
      'invalid',
      encodeTaskCursor(fixture.project.id, normalizeTaskPage({ view: 'all' }), {
        direction: 'after',
        createdAt: 9999999999999,
        id: 'missing',
      }),
      encodeTaskCursor(fixture.project.id, normalizeTaskPage({ view: 'all' }), {
        direction: 'before',
        createdAt: 0,
        id: 'missing',
      }),
    ]) {
      const reset = await load({ view: 'all', cursor });
      expect(reset.tasks).toEqual(first.tasks);
      expect(reset.page.reset).toBe(true);
      expect(reset.page.previousCursor).toBeNull();
    }
    for (const change of [
      { q: 'Needle' },
      { status: 'READY' as const },
      { available: true },
      { view: 'closed' as const },
      { pageSize: 17 },
    ]) {
      const input = { view: 'all' as const, ...change };
      const reset = await load({ ...input, cursor: first.page.nextCursor! });
      expect(reset.tasks).toEqual((await load(input)).tasks);
      expect(reset.page.reset).toBe(true);
      expect(reset.page.previousCursor).toBeNull();
    }
    const empty = await load({ view: 'all', q: 'no such task' });
    expect(empty.tasks).toEqual([]);
    expect(empty.page).toMatchObject({
      total: 0,
      previousCursor: null,
      nextCursor: null,
      reset: false,
    });
    expect((await load({ view: 'all', pageSize: 10000 })).tasks).toHaveLength(100);
  });

  it('keeps a partial final page and correct reverse boundaries for a non-dividing page size', async () => {
    const pages = await traverse({ view: 'all', pageSize: 99 });
    expect(pages).toHaveLength(11);
    expect(pages.at(-1)!.tasks).toHaveLength(10);
    const previous = await load({
      view: 'all',
      pageSize: 99,
      cursor: pages.at(-1)!.page.previousCursor!,
    });
    expect(previous.tasks).toEqual(pages.at(-2)!.tasks);
    const finalAgain = await load({ view: 'all', pageSize: 99, cursor: previous.page.nextCursor! });
    expect(finalAgain.tasks).toEqual(pages.at(-1)!.tasks);
  });
  it('retains immutable publication metadata for page tasks and handles a project with no tasks', async () => {
    const emptyProject = await fixture.app.createSeedProject('qa22_owner', {
      name: 'Empty list',
      slug: 'pagination-empty',
      tagline: 'Empty task fixture',
      descriptionMarkdown: 'No tasks.',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const empty = await fixture.app.listProjectTaskPage(emptyProject.slug, 'qa22_owner');
    expect(empty.totals.all).toBe(0);
    expect(empty.page).toMatchObject({ total: 0, previousCursor: null, nextCursor: null });
    const poll = await fixture.app.createProposal(
      'qa22_owner',
      fixture.project.id,
      'Pagination task plan',
      'Review this local saved fixture.',
    );
    const view = await fixture.app.getScopedProposalView(
      fixture.project.slug,
      poll.id,
      'qa22_owner',
    );
    const taskIds = ['tsk_qa22_0010', 'tsk_qa22_0020'];
    await fixture.app.submitTaskPublication('qa22_owner', fixture.project.id, {
      proposalId: poll.id,
      optionKey: view.options[0]!.key,
      taskIds,
      dependencies: [{ taskId: taskIds[1]!, dependsOnTaskIds: [taskIds[0]!] }],
    });
    const legacy = await fixture.app.listProjectTasks(fixture.project.slug, 'qa22_owner');
    const page = await load({ view: 'all' });
    for (const id of taskIds)
      expect(page.tasks.find((task) => task.id === id)).toEqual(
        listed(legacy.tasks.find((task) => task.id === id)!),
      );
    expect(page.tasks.find((task) => task.id === taskIds[1])?.publication).toMatchObject({
      state: 'SUBMITTED',
      roadmapPosition: 2,
      dependsOnTaskIds: [taskIds[0]],
      reviewStatus: 'PENDING',
    });
  });
  it('counts ordinary draft and submitted READY tasks as unpublished without changing saved status or availability', async () => {
    const before = await load();
    const draft = await fixture.app.createTask('qa22_owner', fixture.project.id, { ...taskPageFields, title: 'Ordinary readiness draft' });
    const submission = await fixture.app.createTask('qa22_owner', fixture.project.id, { ...taskPageFields, title: 'Ordinary readiness submission' });
    const poll = await fixture.app.createProposal('qa22_owner', fixture.project.id, 'Readiness fixture', 'Local ordinary publication counts.');
    const view = await fixture.app.getScopedProposalView(fixture.project.slug, poll.id, 'qa22_owner');
    await fixture.app.submitTaskPublication('qa22_owner', fixture.project.id, {
      proposalId: poll.id, optionKey: view.options[0]!.key, taskIds: [submission.id], dependencies: [],
    });
    const page = await load({ q: 'Ordinary readiness', status: 'READY' });
    expect(page.tasks).toHaveLength(2);
    expect(page.tasks.find((task) => task.id === draft.id)).toMatchObject({ status: 'READY', publication: { state: 'DRAFT' } });
    expect(page.tasks.find((task) => task.id === submission.id)).toMatchObject({ status: 'READY', publication: { state: 'SUBMITTED' } });
    expect(page.totals.ready).toBe(before.totals.ready);
    expect(page.totals.unpublished).toBe(before.totals.unpublished + 2);
    expect(page.totals.open).toBe(before.totals.open + 2);
    expect(page.totals.ready + page.totals.underway + page.totals.backlog + page.totals.unpublished).toBe(page.totals.open);
    expect((await load({ q: 'Ordinary readiness', available: true })).tasks).toEqual([]);
    expect((await load({ q: 'Ordinary readiness' }, null)).tasks).toEqual([]);
    expect((await load({}, null)).totals.unpublished).toBe(0);
  });

});
