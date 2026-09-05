import Link from 'next/link';
import { TASK_STATUSES } from '@multiplayer/domain';
import { hasTaskFilters, taskFilterHref, type SavedTaskFilters } from '../../lib/task-filters';
import { humanize } from './labels';

/** Native GET keeps the filter URL shareable and works without client JavaScript. */
export function TaskFilters({ base, filters }: { base: string; filters: SavedTaskFilters }) {
  const clearHref = taskFilterHref(base, {
    view: filters.view,
    q: '',
    status: '',
    available: false,
  });
  return (
    <form action={base} method="get" aria-label="Filter tasks" className="mt-5 grid min-w-0 gap-3">
      <input type="hidden" name="view" value={filters.view} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(150px,220px)]">
        <div className="td-field min-w-0">
          <label htmlFor="task-search" className="td-label">
            Search tasks
          </label>
          <input
            id="task-search"
            name="q"
            type="search"
            className="td-input min-w-0"
            defaultValue={filters.q}
            placeholder="Title or task ID"
          />
        </div>
        <div className="td-field min-w-0">
          <label htmlFor="task-status" className="td-label">
            Saved status
          </label>
          <select
            id="task-status"
            name="status"
            className="td-input min-w-0"
            defaultValue={filters.status}
          >
            <option value="">Any status</option>
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {humanize(status)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
        <label
          htmlFor="task-available"
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-[13px] text-[var(--text-secondary)]"
        >
          <input
            id="task-available"
            name="available"
            type="checkbox"
            value="1"
            defaultChecked={filters.available}
            aria-describedby="task-available-help"
          />
          Available to claim
        </label>
        <button type="submit" className="td-btn td-btn-sm">
          Apply filters
        </button>
        {hasTaskFilters(filters) ? (
          <Link href={clearHref} className="td-btn td-btn-ghost td-btn-sm">
            Clear filters
          </Link>
        ) : null}
      </div>
      {filters.available ? (
        <p id="task-available-help" className="td-hint !mt-0">
          Unclaimed Backlog and Ready tasks. Confirm readiness before implementation.
        </p>
      ) : (
        <span id="task-available-help" className="sr-only">
          Unclaimed Backlog and Ready tasks; a claim coordinates work.
        </span>
      )}
    </form>
  );
}
