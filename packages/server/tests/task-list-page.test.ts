import { beforeAll, describe, expect, it } from 'vitest';
import type { ProjectTaskPage, TaskPageRequest } from '../src/task-list-page.js';
import { encodeTaskCursor, normalizeTaskPage } from '../src/task-list-page.js';
import { taskPageFixture } from './helpers/task-page-fixture.js';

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

  it('preserves current visible TaskSummary fields and publication scope in rows and totals', async () => {
    for (const viewer of ['qa22_owner', null]) {
      const legacy = await fixture.app.listProjectTasks(fixture.project.slug, viewer);
      const pages = await traverse({ view: 'all' }, viewer);
      const orderedLegacy = [...legacy.tasks].sort((a, b) => (a.id < b.id ? -1 : 1));
      expect(pages.flatMap((page) => page.tasks)).toEqual(orderedLegacy);
      expect(pages[0]!.totals.all).toBe(viewer ? 1000 : 900);
      expect(pages[0]!.totals.all).toBe(legacy.tasks.length);
      expect(pages[0]!.totals.open + pages[0]!.totals.closed).toBe(legacy.tasks.length);
      expect(pages[0]!.totals.ready + pages[0]!.totals.underway + pages[0]!.totals.backlog).toBe(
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
      expect(pages.flatMap((page) => page.tasks)).toEqual(expected);
      for (const page of pages) {
        expect(page.filteredCounts).toEqual(counts);
        expect(page.page.total).toBe(expected.length);
        expect(page.totals).toEqual({
          all: 1000,
          open: 750,
          closed: 250,
          ready: 125,
          underway: 500,
          backlog: 125,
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
    const emptyProject = await fixture.app.createProject('qa22_owner', {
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
        legacy.tasks.find((task) => task.id === id),
      );
    expect(page.tasks.find((task) => task.id === taskIds[1])?.publication).toMatchObject({
      state: 'SUBMITTED',
      roadmapPosition: 2,
      dependsOnTaskIds: [taskIds[0]],
      reviewStatus: 'PENDING',
    });
  });
});
