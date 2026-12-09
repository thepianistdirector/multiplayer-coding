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
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Quests' }]}
        meta={<span>{plural(totals.all, 'quest')}</span>}
      />
      {totals.all > 0 ? (
        <ViewBar label="Show">
          <Seg
            label="Quest views"
            items={[
              {
                label: 'Open',
                href: taskFilterHref(base, { ...filters, view: 'open' }),
                current: view === 'open',
                count: filteredCounts.open,
              },
              {
                label: 'Closed',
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
          title="Quests"
          count={totals.all}
          sub={totals.all > 0 ? readinessSummary(readiness) : undefined}
          actions={
            canCreate ? (
              <Link href={`${base}/new`} className="td-btn td-btn-primary">
                New quest
              </Link>
            ) : undefined
          }
        />
        {/* Publication happens on a proposal in discussion; the proposal page carries the plan editor. */}
        {canCreate && readiness.unpublished > 0 ? (
          <p className="td-more">
            <Link href={`/p/${project.slug}/proposals`} className="td-link">Publish</Link>
          </p>
        ) : null}

        {totals.all > 0 ? (
          <>
            <TaskFilters key={taskFilterHref(base, filters)} base={base} filters={filters} />
            {filtered ? (
              <p role="status" className="td-more">
                {plural(page.total, 'match', 'matches')}
              </p>
            ) : null}
          </>
        ) : null}

        {page.reset ? (
          <p role="status" className="td-more">
            Showing the first page.
          </p>
        ) : null}

        <div className="mt-6">
          {totals.all === 0 ? (
            <Empty
              title="No quests yet."
              actions={
                <Link href={`/p/${project.slug}/proposals`} className="td-btn td-btn-sm">
                  See proposals
                </Link>
              }
            />
          ) : shown.length === 0 && filtered ? (
            <Empty
              title="No quests match these filters."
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
              title={view === 'open' ? 'No open quests.' : 'No completed or cancelled quests.'}
              body={
                view === 'open'
                  ? `${plural(totals.closed, 'quest')} completed or cancelled.`
                  : `${plural(totals.open, 'quest')} open.`
              }
              actions={
                <Link
                  href={view === 'open' ? `${base}?view=closed` : base}
                  className="td-btn td-btn-sm"
                >
                  {view === 'open' ? 'Show closed' : 'Show open'}
                </Link>
              }
            />
          ) : (
            <section
              aria-label={
                view === 'open'
                  ? 'Open quests'
                  : view === 'closed'
                    ? 'Done and cancelled quests'
                    : 'All quests'
              }
            >
              <ProjectWorkListTasks slug={project.slug} tasks={shown} />
              {page.previousCursor || page.nextCursor ? (
                <nav aria-label="Quest pages" className="mt-6 flex flex-wrap gap-3">
                  {page.previousCursor ? (
                    <Link
                      className="td-btn td-btn-sm"
                      href={taskPageHref(base, filters, page.previousCursor)}
                    >
                      Previous quests
                    </Link>
                  ) : null}
                  {page.nextCursor ? (
                    <Link
                      className="td-btn td-btn-sm"
                      href={taskPageHref(base, filters, page.nextCursor)}
                    >
                      Next quests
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
