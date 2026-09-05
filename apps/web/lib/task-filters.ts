import { TASK_STATUSES, type TaskStatus } from '@multiplayer/domain';
import type { TaskSummary } from '@multiplayer/server';

export type TaskView = 'open' | 'closed' | 'all';
export type SavedTaskFilters = {
  view: TaskView;
  q: string;
  status: TaskStatus | '';
  available: boolean;
};
type Query = Record<string, string | string[] | undefined>;
type FilterableTask = Pick<TaskSummary, 'id' | 'title' | 'status' | 'claim' | 'publication'>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** Query parameters are display choices over the existing saved task read. */
export function readTaskFilters(query: Query): SavedTaskFilters {
  const view = first(query.view);
  const status = first(query.status);
  return {
    view: view === 'closed' || view === 'all' ? view : 'open',
    q: first(query.q),
    status: (TASK_STATUSES as readonly string[]).includes(status) ? (status as TaskStatus) : '',
    available: first(query.available) === '1',
  };
}

export function hasTaskFilters(filters: SavedTaskFilters): boolean {
  return Boolean(filters.q.trim() || filters.status || filters.available);
}

/** A coordination claim is possible in these saved states; it does not imply execution readiness. */
export function isAvailableToClaim(task: FilterableTask): boolean {
  const unpublished = task.publication?.state === 'DRAFT' || task.publication?.state === 'SUBMITTED';
  return !unpublished && (task.status === 'BACKLOG' || task.status === 'READY') && task.claim == null;
}

/** Filtering retains the existing order and never mutates the source rows. No pagination is performed. */
export function filterSavedTasks<T extends FilterableTask>(
  tasks: readonly T[],
  filters: SavedTaskFilters,
): T[] {
  const query = filters.q.trim().toLowerCase();
  return tasks.filter((task) => {
    const closed = task.status === 'DONE' || task.status === 'CANCELLED';
    if (filters.view === 'open' && closed) return false;
    if (filters.view === 'closed' && !closed) return false;
    if (filters.status && task.status !== filters.status) return false;
    if (filters.available && !isAvailableToClaim(task)) return false;
    return (
      !query || task.title.toLowerCase().includes(query) || task.id.toLowerCase().includes(query)
    );
  });
}

/** View links preserve filters; passing a fresh empty filter clears them without changing view. */
export function taskFilterHref(base: string, filters: SavedTaskFilters): string {
  const query = new URLSearchParams();
  if (filters.view !== 'open') query.set('view', filters.view);
  if (filters.q) query.set('q', filters.q);
  if (filters.status) query.set('status', filters.status);
  if (filters.available) query.set('available', '1');
  const search = query.toString();
  return search ? `${base}?${search}` : base;
}

/** Page cursors retain every filter; forms and view switches deliberately omit them. */
export function taskPageHref(base: string, filters: SavedTaskFilters, cursor: string): string {
  const href = taskFilterHref(base, filters);
  return `${href}${href.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}`;
}
export function readTaskPageCursor(query: Query): string | undefined {
  return first(query.cursor) || undefined;
}
