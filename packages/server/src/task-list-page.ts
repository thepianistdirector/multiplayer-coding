import { TASK_STATUSES, type TaskStatus } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Project, Task } from './models.js';
import { toTaskSummary, type TaskSummary } from './query-types.js';
import { canReadTaskPublication, getTaskPublicationSummary, openPrerequisites } from './task-publications.js';

export type TaskListView = 'open' | 'closed' | 'all';
export interface TaskPageRequest {
  view?: TaskListView;
  q?: string;
  status?: TaskStatus | '';
  available?: boolean;
  cursor?: string | undefined;
  pageSize?: number;
}
export interface TaskPageFilters {
  view: TaskListView;
  q: string;
  status: TaskStatus | '';
  available: boolean;
  pageSize: number;
}
export interface TaskViewCounts {
  all: number;
  open: number;
  closed: number;
}
export interface ProjectTaskPage {
  project: Project;
  tasks: TaskSummary[];
  /** All visible saved tasks, before display filters. */
  totals: TaskViewCounts & { ready: number; underway: number; backlog: number; unpublished: number };
  /** Search/status/availability matches, before selecting an open/closed view. */
  filteredCounts: TaskViewCounts;
  page: {
    size: number;
    total: number;
    previousCursor: string | null;
    nextCursor: string | null;
    reset: boolean;
  };
}
export interface TaskPageCursor {
  direction: 'after' | 'before';
  createdAt: number;
  id: string;
}
export function normalizeTaskPage(input: TaskPageRequest = {}): TaskPageFilters {
  return {
    view: input.view === 'all' || input.view === 'closed' ? input.view : 'open',
    q: typeof input.q === 'string' ? input.q.trim() : '',
    status: (TASK_STATUSES as readonly unknown[]).includes(input.status)
      ? (input.status as TaskStatus)
      : '',
    available: input.available === true,
    pageSize: Number.isInteger(input.pageSize) ? Math.min(100, Math.max(1, input.pageSize!)) : 50,
  };
}
function scope(projectId: string, filters: TaskPageFilters): string {
  return JSON.stringify([
    projectId,
    filters.view,
    filters.q.toLowerCase(),
    filters.status,
    filters.available,
    filters.pageSize,
  ]);
}
export function encodeTaskCursor(
  projectId: string,
  filters: TaskPageFilters,
  cursor: TaskPageCursor,
): string {
  return Buffer.from(
    JSON.stringify({ v: 1, scope: scope(projectId, filters), ...cursor }),
  ).toString('base64url');
}
export function decodeTaskCursor(
  projectId: string,
  filters: TaskPageFilters,
  raw?: string,
): TaskPageCursor | null {
  if (!raw || raw.length > 16000) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      value.v !== 1 ||
      value.scope !== scope(projectId, filters) ||
      !['after', 'before'].includes(value.direction) ||
      !Number.isSafeInteger(value.createdAt) ||
      typeof value.id !== 'string' ||
      !value.id
    )
      return null;
    return { direction: value.direction, createdAt: value.createdAt, id: value.id };
  } catch {
    return null;
  }
}
export function taskIsClosed(status: string): boolean {
  return status === 'DONE' || status === 'CANCELLED';
}
export function taskIsUnderway(status: string): boolean {
  return ['CLAIMED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW'].includes(status);
}
export function taskInView(status: string, view: TaskListView): boolean {
  return view === 'all' || taskIsClosed(status) === (view === 'closed');
}
/** Byte ordering matches the database's C collation, including tied creation timestamps. */
export function compareTaskKeys(
  a: Pick<Task, 'createdAt' | 'id'>,
  b: Pick<Task, 'createdAt' | 'id'>,
): number {
  return a.createdAt - b.createdAt || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id));
}
export function taskPageNavigation(
  projectId: string,
  filters: TaskPageFilters,
  rows: Pick<Task, 'createdAt' | 'id'>[],
  total: number,
  previous: boolean,
  next: boolean,
  reset: boolean,
): ProjectTaskPage['page'] {
  const first = rows[0],
    last = rows.at(-1);
  return {
    size: filters.pageSize,
    total,
    reset,
    previousCursor:
      previous && first
        ? encodeTaskCursor(projectId, filters, {
            direction: 'before',
            createdAt: first.createdAt,
            id: first.id,
          })
        : null,
    nextCursor:
      next && last
        ? encodeTaskCursor(projectId, filters, {
            direction: 'after',
            createdAt: last.createdAt,
            id: last.id,
          })
        : null,
  };
}

export async function listProjectTaskPage(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
  input: TaskPageRequest = {},
): Promise<ProjectTaskPage> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const filters = normalizeTaskPage(input);
  let cursor = decodeTaskCursor(project.id, filters, input.cursor);
  let reset = Boolean(input.cursor && !cursor);
  const candidates = app.db.tasks.filter((task) => task.projectId === project.id);
  const visible = await Promise.all(
    candidates.map((task) => canReadTaskPublication(app, project, task, viewerId)),
  );
  const tasks = candidates.filter((_, index) => visible[index]);
  const totals = { all: tasks.length, open: 0, closed: 0, ready: 0, underway: 0, backlog: 0, unpublished: 0 };
  const filteredCounts = { all: 0, open: 0, closed: 0 };
  const q = filters.q.toLowerCase();
  const publicationStates = new Map(
    app.db.taskPublicationEntries.filter((entry) => entry.projectId === project.id).map((entry) => [entry.taskId, entry.state]),
  );
  const matching = tasks
    .filter((task) => {
      const closed = taskIsClosed(task.status);
      const state = publicationStates.get(task.id) ?? 'DRAFT';
      totals[closed ? 'closed' : 'open']++;
      if (!closed)
        totals[
          state === 'DRAFT' || state === 'SUBMITTED' ? 'unpublished'
            : task.status === 'READY' ? 'ready' : taskIsUnderway(task.status) ? 'underway' : 'backlog'
        ]++;
      if (filters.status && filters.status !== task.status) return false;
      if (q && !task.title.toLowerCase().includes(q) && !task.id.toLowerCase().includes(q))
        return false;
      if (filters.available) {
        if (
          task.claim != null ||
          !['BACKLOG', 'READY'].includes(task.status) ||
          (state !== 'PUBLISHED' && state !== 'LEGACY_UNREVIEWED') ||
          openPrerequisites(app.db, task).length > 0
        )
          return false;
      }
      filteredCounts.all++;
      filteredCounts[closed ? 'closed' : 'open']++;
      return taskInView(task.status, filters.view);
    })
    .sort(compareTaskKeys);
  const select = () => {
    const eligible = cursor
      ? matching.filter((task) =>
          cursor!.direction === 'after'
            ? compareTaskKeys(task, cursor!) > 0
            : compareTaskKeys(task, cursor!) < 0,
        )
      : matching;
    return cursor?.direction === 'before'
      ? eligible.slice(-filters.pageSize)
      : eligible.slice(0, filters.pageSize);
  };
  let rows = select();
  if (rows.length === 0 && matching.length > 0 && cursor) {
    cursor = null;
    reset = true;
    rows = select();
  }
  const firstIndex = rows.length ? matching.indexOf(rows[0]!) : 0;
  return {
    project,
    totals,
    filteredCounts,
    tasks: rows.map((task) => ({
      ...toTaskSummary(
        task,
        app.db.users.find((user) => user.id === task.claim?.userId)?.displayName,
      ),
      publication: getTaskPublicationSummary(app.db, task),
    })),
    page: taskPageNavigation(
      project.id,
      filters,
      rows,
      matching.length,
      firstIndex > 0,
      firstIndex + rows.length < matching.length,
      reset,
    ),
  };
}
