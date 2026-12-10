import Link from 'next/link';
import { Empty } from '../../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../../../components/tanduna/LocationBar';
import { TaskRequirementsForm } from '../../../../../../../components/tanduna/TaskRequirementsForm';
import { requireActor } from '../../../../../../../lib/actor';
import { getApp } from '../../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../../lib/not-found';
import { initialRequirementsValues, modelsFitControls } from '../../../../../../../lib/task-requirements-form';
import { saveRequirementsAction } from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Planning requirements' };

const sameModelChoice = (left: { provider: string; model: string; effort: string }, right: { provider: string; model: string; effort: string }) =>
  left.provider === right.provider && left.model === right.model && left.effort === right.effort;

/** The server's completeness messages say "task"; the app says quest. */
const questWording = (message: string) => message.replace(/\btask\b/g, 'quest');

/**
 * Planning requirements for a draft quest. Shown to maintainers while the quest is an
 * unclaimed, unsuperseded draft; the server still enforces the full edit boundary.
 */
export default async function TaskRequirementsPage({
  params,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
}) {
  const { projectSlug, taskId } = await params;
  const user = await requireActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(projectSlug, taskId, user.id));
  const taskPath = `/projects/${project.slug}/quests/${task.id}`;
  const crumbs = [
    { label: project.name, href: `/projects/${project.slug}` },
    { label: 'Quests', href: `/projects/${project.slug}/quests` },
    { label: task.title, href: taskPath },
    { label: 'Planning requirements' },
  ];
  const back = <Link href={taskPath} className="td-btn td-btn-sm">Back to quest</Link>;
  const canMaintain = (await app.capabilitiesFor(user.id, project)).has('task.create');
  const { task: summary } = await app.getScopedTaskView(projectSlug, taskId, user.id);
  const editable =
    summary.publication?.state === 'DRAFT' &&
    !task.supersession &&
    !task.claim &&
    (task.status === 'BACKLOG' || task.status === 'READY');
  let body;
  if (!canMaintain) {
    body = <div className="mt-6"><Empty title="A maintainer sets planning requirements." body="Ask a project maintainer to complete them." actions={back} /></div>;
  } else if (!editable) {
    body = (
      <div className="mt-6">
        <Empty
          title="These requirements are fixed."
          body="Planning requirements change only on an unclaimed draft quest. Post a new quest to change them."
          actions={back}
        />
      </div>
    );
  } else {
    const [{ completeness }, connection] = await Promise.all([
      app.getTaskPlanningRequirements(user.id, task.id),
      app.getProjectRepositoryConnection(projectSlug, user.id).catch(() => null),
    ]);
    const repository = task.fields.repositoryId
      ? connection && connection.id === task.fields.repositoryId
        ? connection.fullName
        : task.fields.repositoryId
      : null;
    const missing = completeness.issues;
    body = (
      <>
        {missing.length ? (
          <div className="td-notice mt-6" data-tone="accent">
            <p className="font-medium text-[var(--text-primary)]">Still missing</p>
            <ul className="list-disc pl-5">
              {missing.map((issue) => (
                <li key={`${issue.path}:${issue.code}`}>{questWording(issue.message)}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="td-notice mt-6" data-tone="success">Complete. The quest brief carries every requirement.</p>
        )}
        <TaskRequirementsForm
          action={saveRequirementsAction}
          slug={project.slug}
          taskId={task.id}
          initialValues={initialRequirementsValues(task.revision, task.planningRequirements ?? null, task.modelRequirement ?? null)}
          saved={{
            repository,
            baseSha: task.fields.baseSha,
            deliverableKind: task.fields.expectedArtifactType,
            commands: [...task.fields.requiredCommands],
            models: (task.modelRequirement?.allowed ?? []).map(({ provider, model, minEffort }) => ({ provider, model, minEffort })),
            keptModels: modelsFitControls(task.planningRequirements ?? null, task.modelRequirement ?? null)
              ? null
              : (task.planningRequirements?.models?.allowed ?? []).map((choice) => {
                  const plan = task.planningRequirements!.models!;
                  const role = plan.recommended && sameModelChoice(plan.recommended, choice) ? ' · recommended' : plan.fallback && sameModelChoice(plan.fallback, choice) ? ' · fallback' : '';
                  return `${choice.provider}/${choice.model} at ${choice.effort}${role}`;
                }),
          }}
        />
      </>
    );
  }
  return (
    <>
      <Bar crumbs={crumbs} meta={<span>rev {task.revision}</span>} />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Planning requirements" sub="What a contributor's agent needs before this quest is published." />
        {body}
      </main>
    </>
  );
}
