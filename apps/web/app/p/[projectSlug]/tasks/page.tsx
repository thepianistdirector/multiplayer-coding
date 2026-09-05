import Link from 'next/link';
import { TaskFilters } from '../../../../components/tanduna/TaskFilters';
import {
  hasTaskFilters,
  readTaskFilters,
  readTaskPageCursor,
  taskFilterHref,
  taskPageHref,
} from '../../../../lib/task-filters';
import { Empty } from '../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Seg, ViewBar } from '../../../../components/tanduna/LocationBar';
import {
  ProjectWorkListTasks,
  readinessSummary,
} from '../../../../components/tanduna/ProjectWorkList';
import { plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectTaskPage } from '../../../../lib/scoped';

export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug } = await params;
  const query = await searchParams;
  const filters = readTaskFilters(query);
  const { view } = filters;
  const user = await currentActor();
  const app = await getApp();
  const {
    project,
    tasks: shown,
    totals,
    filteredCounts,
    page,
  } = await loadOrNotFound(() =>
    listProjectTaskPage(app, projectSlug, user?.id ?? null, {
      ...filters,
      cursor: readTaskPageCursor(query),
    }),
  );
  const canCreate = user ? (await app.capabilitiesFor(user.id, project)).has('task.create') : false;
  const filtered = hasTaskFilters(filters);
  const base = `/p/${project.slug}/tasks`;
  // Readiness comes from saved task status only; no repository or license fact is read here.
  const readiness = totals;

  return (
    <>
      <Bar
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Tasks' }]}
        meta={<span>{plural(totals.all, 'task')}</span>}
      />
      {totals.all > 0 ? (
        <ViewBar label="Show">
          <Seg
            label="Task views"
            items={[
              {
                label: 'Open',
                href: taskFilterHref(base, { ...filters, view: 'open' }),
                current: view === 'open',
                count: filteredCounts.open,
              },
              {
                label: 'Done and cancelled',
                href: taskFilterHref(base, { ...filters, view: 'closed' }),
                current: view === 'closed',
                count: filteredCounts.closed,
              },
              {
                label: 'All',
                href: taskFilterHref(base, { ...filters, view: 'all' }),
                current: view === 'all',
                count: filteredCounts.all,
              },
            ]}
          />
        </ViewBar>
      ) : null}
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Tasks"
          count={totals.all}
          sub={totals.all > 0 ? readinessSummary(readiness) : undefined}
          actions={
            canCreate ? (
              <Link href={`${base}/new`} className="td-btn td-btn-primary">
                New task
              </Link>
            ) : undefined
          }
        />

        {canCreate ? (
          <p className="td-more">
            Open a task to submit it, or an ordered task set with dependencies, against a poll in
            discussion. Draft and submitted work stays with maintainers until review and approval
            publish it.
          </p>
        ) : null}
        {totals.all > 0 ? (
          <>
            <TaskFilters key={taskFilterHref(base, filters)} base={base} filters={filters} />
            <p role="status" className="td-more">
              {plural(shown.length, 'task')} on this page · {plural(page.total, 'matching task')} in
              this view.
            </p>
          </>
        ) : null}

        {page.reset ? (
          <p role="status" className="td-more">
            The saved page no longer matches this list. Showing the first page.
          </p>
        ) : null}

        <div className="mt-6">
          {totals.all === 0 ? (
            <Empty
              title="No tasks yet."
              body="Maintainers can add work with acceptance criteria or turn an approved proposal into a task."
              actions={
                <Link href={`/p/${project.slug}/proposals`} className="td-btn td-btn-sm">
                  See proposals
                </Link>
              }
            />
          ) : shown.length === 0 && filtered ? (
            <Empty
              title="No tasks match these filters."
              body="Try a different search, status or view."
              actions={
                <Link
                  href={taskFilterHref(base, { view, q: '', status: '', available: false })}
                  className="td-btn td-btn-sm"
                >
                  Clear filters
                </Link>
              }
            />
          ) : shown.length === 0 ? (
            <Empty
              title={view === 'open' ? 'No open tasks.' : 'No completed or cancelled tasks.'}
              body={
                view === 'open'
                  ? `${plural(totals.closed, 'task')} completed or cancelled.`
                  : `${plural(totals.open, 'task')} open.`
              }
              actions={
                <Link
                  href={view === 'open' ? `${base}?view=closed` : base}
                  className="td-btn td-btn-sm"
                >
                  {view === 'open' ? 'Show done and cancelled' : 'Show open tasks'}
                </Link>
              }
            />
          ) : (
            <section
              aria-label={
                view === 'open'
                  ? 'Open tasks'
                  : view === 'closed'
                    ? 'Done and cancelled tasks'
                    : 'All tasks'
              }
            >
              <ProjectWorkListTasks slug={project.slug} tasks={shown} />
              {page.previousCursor || page.nextCursor ? (
                <nav aria-label="Task pages" className="mt-6 flex flex-wrap gap-3">
                  {page.previousCursor ? (
                    <Link
                      className="td-btn td-btn-sm"
                      href={taskPageHref(base, filters, page.previousCursor)}
                    >
                      Previous tasks
                    </Link>
                  ) : null}
                  {page.nextCursor ? (
                    <Link
                      className="td-btn td-btn-sm"
                      href={taskPageHref(base, filters, page.nextCursor)}
                    >
                      Next tasks
                    </Link>
                  ) : null}
                </nav>
              ) : null}
            </section>
          )}
        </div>
      </main>
    </>
  );
}
