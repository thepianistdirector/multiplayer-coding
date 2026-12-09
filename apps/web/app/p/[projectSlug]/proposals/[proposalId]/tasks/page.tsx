import { notFound } from 'next/navigation';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import { TaskWaveEditor } from '../../../../../../components/tanduna/TaskWaveEditor';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { publicationReviewMode } from '../../../../../../lib/task-publication-web';
import {
  getTaskPlanAction,
  saveTaskPlanAction,
  submitTaskPlanAction,
} from '../../../tasks/wave-actions';
import {
  getTaskPublicationAction,
  reviewTaskPublicationAction,
} from '../../../tasks/publication-actions';

export default async function TaskPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; proposalId: string }>;
  searchParams: Promise<{ task?: string | string[] }>;
}) {
  const { projectSlug, proposalId } = await params,
    query = await searchParams;
  const actor = await requireActor(),
    app = await getApp();
  const view = await loadOrNotFound(() =>
    app.getScopedProposalView(projectSlug, proposalId, actor.id),
  );
  if (!view.canMaintain) notFound();
  const draft = await loadOrNotFound(() =>
    app.getTaskPublicationDraft(projectSlug, proposalId, actor.id),
  );
  const publication = view.publicationId
    ? await loadOrNotFound(() => app.getTaskPublication(projectSlug, view.publicationId!, actor.id))
    : null;
  const tasks = publication
    ? []
    : (await app.listProjectTasks(projectSlug, actor.id)).tasks.filter(
        (task) => task.publication?.state === 'DRAFT' && task.claim === null,
      );
  const initialId = Array.isArray(query.task) ? query.task[0] : query.task;
  const initialTaskId = tasks.some((task) => task.id === initialId) ? initialId : undefined;
  return (
    <>
      <Bar
        crumbs={[
          { label: view.project.name, href: `/p/${projectSlug}` },
          { label: view.proposal.title, href: `/p/${projectSlug}/proposals/${proposalId}` },
          { label: 'Quest plan' },
        ]}
      />
      <main className="td-content td-content-wide">
        <ContentTitle title="Prepare a quest plan" sub={view.proposal.title} />
        <TaskWaveEditor
          key={proposalId}
          proposalId={proposalId}
          projectSlug={projectSlug}
          pollStatus={view.proposal.status}
          initialDraft={draft}
          initialTaskId={initialTaskId}
          initialPublication={publication}
          tasks={tasks.map((task) => ({ id: task.id, title: task.title }))}
          options={view.options.map((option) => ({
            key: option.key,
            label: option.label,
            body: option.explanation,
          }))}
          reviewMode={publicationReviewMode(app)}
          actions={{
            get: getTaskPlanAction.bind(null, projectSlug, proposalId),
            save: saveTaskPlanAction.bind(null, projectSlug),
            submit: submitTaskPlanAction.bind(null, projectSlug),
            getPublication: getTaskPublicationAction.bind(null, projectSlug),
            review: reviewTaskPublicationAction.bind(null, projectSlug),
          }}
        />
      </main>
    </>
  );
}
