import Link from 'next/link';
import { Bar, ContentTitle } from '../../../../../../../components/tanduna/LocationBar';
import { TaskSupersessionForm } from '../../../../../../../components/tanduna/TaskSupersessionForm';
import { TaskSupersessionNotice } from '../../../../../../../components/tanduna/TaskSupersessionNotice';
import { isFrameworkControlError } from '../../../../../../../lib/conversation-form';
import { requireActor } from '../../../../../../../lib/actor';
import { getApp } from '../../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../../lib/not-found';
import {
  replacementPlanPage,
  supersessionTaskView,
  type ReplacementPage,
} from '../../../../../../../lib/task-supersession-form';
import {
  supersedeTaskAction,
  listReplacementPlansAction,
  reloadSupersessionTaskAction,
} from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Mark quest superseded' };

export default async function SupersedeTaskPage({
  params,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
}) {
  const { projectSlug, taskId } = await params;
  const actor = await requireActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() =>
    app.getScopedTask(projectSlug, taskId, actor.id),
  );
  const allowed =
    project.visibility === 'PUBLIC' &&
    (await app.capabilitiesFor(actor.id, project)).has('task.create');
  const { task: summary } = await loadOrNotFound(() =>
    app.getScopedTaskView(projectSlug, taskId, actor.id),
  );
  const view = supersessionTaskView(task, summary.publication);
  let plans: ReplacementPage = { plans: [], nextCursor: null, reset: false };
  let error: string | null = null;
  if (allowed && view.eligible) {
    try {
      plans = replacementPlanPage(
        await app.listPublishedTaskPlans(projectSlug, actor.id, { limit: 10 }),
      );
    } catch (caught) {
      if (isFrameworkControlError(caught)) throw caught;
      error = 'Published plans could not be loaded. Retry the list below.';
    }
  }
  const href = `/projects/${project.slug}/quests/${task.id}`;
  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/projects/${project.slug}` },
          { label: task.title, href },
          { label: 'Mark superseded' },
        ]}
      />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Mark quest superseded" sub={task.title} />
        {view.supersession ? (
          <TaskSupersessionNotice slug={project.slug} supersession={view.supersession} />
        ) : allowed ? (
          <TaskSupersessionForm
            slug={project.slug}
            initialTask={view}
            initialPlans={plans}
            initialPlanError={error}
            actions={{
              submit: supersedeTaskAction.bind(null, project.slug, task.id),
              list: listReplacementPlansAction.bind(null, project.slug, task.id),
              reload: reloadSupersessionTaskAction.bind(null, project.slug, task.id),
            }}
          />
        ) : (
          <p className="td-notice mt-6">
            A maintainer can supersede an unclaimed Backlog or Ready legacy quest in a public
            project. This quest is not currently eligible.
          </p>
        )}
        <p className="mt-5">
          <Link className="underline underline-offset-2" href={href}>
            Back to preserved quest
          </Link>
        </p>
      </main>
    </>
  );
}
