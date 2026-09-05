import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Seg, ViewBar } from '../../../../components/tanduna/LocationBar';
import { ProjectWorkListTasks, readinessSummary, taskReadiness } from '../../../../components/tanduna/ProjectWorkList';
import { isOpenTask, plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectTasks } from '../../../../lib/scoped';

type View = 'open' | 'closed' | 'all';

/** The `view` query is a display choice over the same saved rows; anything unknown reads as Open. */
function readView(raw: string | string[] | undefined): View {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === 'closed' || value === 'all' ? value : 'open';
}

export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug } = await params;
  const query = await searchParams;
  const view = readView(query.view);
  const user = await currentActor();
  const app = await getApp();
  const { project, tasks } = await loadOrNotFound(() => listProjectTasks(app, projectSlug, user?.id ?? null));
  const canCreate = user ? (await app.capabilitiesFor(user.id, project)).has('task.create') : false;
  const open = tasks.filter((task) => isOpenTask(task.status));
  const closed = tasks.filter((task) => !isOpenTask(task.status));
  const shown = view === 'open' ? open : view === 'closed' ? closed : tasks;
  const base = `/p/${project.slug}/tasks`;
  // Readiness comes from saved task status only; no repository or license fact is read here.
  const readiness = taskReadiness(tasks);

  return (
    <>
      <Bar
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Tasks' }]}
        meta={<span>{plural(tasks.length, 'task')}</span>}
      />
      {tasks.length > 0 ? (
        <ViewBar label="Show">
          <Seg
            label="Task views"
            items={[
              { label: 'Open', href: base, current: view === 'open', count: open.length },
              { label: 'Done and cancelled', href: `${base}?view=closed`, current: view === 'closed', count: closed.length },
              { label: 'All', href: `${base}?view=all`, current: view === 'all', count: tasks.length },
            ]}
          />
        </ViewBar>
      ) : null}
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Tasks"
          count={tasks.length}
          sub={tasks.length > 0 ? readinessSummary(readiness) : undefined}
          actions={canCreate ? <Link href={`${base}/new`} className="td-btn td-btn-primary">New task</Link> : undefined}
        />

        <div className="mt-6">
          {tasks.length === 0 ? (
            <Empty
              title="No tasks yet."
              body="Maintainers can add work with acceptance criteria or turn an approved proposal into a task."
              actions={
                <Link href={`/p/${project.slug}/proposals`} className="td-btn td-btn-sm">
                  See proposals
                </Link>
              }
            />
          ) : shown.length === 0 ? (
            <Empty
              title={view === 'open' ? 'No open tasks.' : 'No completed or cancelled tasks.'}
              body={
                view === 'open'
                  ? `${plural(closed.length, 'task')} completed or cancelled.`
                  : `${plural(open.length, 'task')} open.`
              }
              actions={
                <Link href={view === 'open' ? `${base}?view=closed` : base} className="td-btn td-btn-sm">
                  {view === 'open' ? 'Show done and cancelled' : 'Show open tasks'}
                </Link>
              }
            />
          ) : (
            <section aria-label={view === 'open' ? 'Open tasks' : view === 'closed' ? 'Done and cancelled tasks' : 'All tasks'}>
              <ProjectWorkListTasks slug={project.slug} tasks={shown} />
            </section>
          )}
        </div>
      </main>
    </>
  );
}
