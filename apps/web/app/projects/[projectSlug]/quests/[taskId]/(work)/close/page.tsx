import Link from 'next/link';
import { Empty } from '../../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../../../components/tanduna/LocationBar';
import { TaskCloseForm } from '../../../../../../../components/tanduna/TaskCloseForm';
import { TaskSupersessionNotice } from '../../../../../../../components/tanduna/TaskSupersessionNotice';
import { requireActor } from '../../../../../../../lib/actor';
import { getApp } from '../../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../../lib/not-found';
import { closeExpectedFields, questCanBeClosed } from '../../../../../../../lib/task-close-form';
import { closeQuestAction } from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Close quest' };

/** Takes an open quest off the board when no newer plan replaces it. */
export default async function CloseQuestPage({ params }: { params: Promise<{ projectSlug: string; taskId: string }> }) {
  const { projectSlug, taskId } = await params;
  const user = await requireActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(projectSlug, taskId, user.id));
  const { task: summary, pledges } = await loadOrNotFound(() => app.getScopedTaskView(projectSlug, taskId, user.id));
  const canMaintain = (await app.capabilitiesFor(user.id, project)).has('task.create');
  const taskPath = `/projects/${project.slug}/quests/${task.id}`;
  const back = <Link href={taskPath} className="td-btn td-btn-sm">Back to quest</Link>;
  let body;
  if (task.supersession) {
    body = <><TaskSupersessionNotice slug={project.slug} supersession={task.supersession} />{back}</>;
  } else if (!canMaintain) {
    body = <div className="mt-6"><Empty title="A maintainer closes quests." body="Ask a project maintainer if this quest should close." actions={back} /></div>;
  } else if (!questCanBeClosed(task, summary.publication, pledges.length)) {
    body = (
      <div className="mt-6">
        <Empty
          title="This quest stays open."
          body="Only an unclaimed, published quest can close. A draft can be edited instead."
          actions={back}
        />
      </div>
    );
  } else {
    body = (
      <>
        {/* The exact snapshot the form confirms: what the maintainer closes is what this page shows. */}
        <dl className="td-box mt-6 grid gap-3">
          <div>
            <dt className="td-label">Goal</dt>
            <dd className="mt-1 whitespace-pre-wrap text-[14px]">{task.fields.goal || 'No goal saved.'}</dd>
          </div>
          <div>
            <dt className="td-label">Permitted models</dt>
            <dd className="mt-1 text-[14px]">
              {task.modelRequirement?.allowed.length
                ? task.modelRequirement.allowed.map((item) => `${item.model}${item.minEffort ? ` (${item.minEffort}+)` : ''}`).join(', ')
                : 'Any model'}
            </dd>
          </div>
        </dl>
        <ul className="td-notice mt-4 list-disc pl-8" data-tone="accent">
          <li>It leaves the board and nobody can claim it.</li>
          <li>Its text stays readable as history, with your reason.</li>
          <li>It never counts as done or shows on anyone&apos;s Record.</li>
        </ul>
        {summary.publication?.state === 'LEGACY_UNREVIEWED' && project.visibility === 'PUBLIC' ? (
          <p className="td-hint mt-3">
            Moving the work into a newer plan instead? <Link className="td-link" href={`${taskPath}/supersede`}>Mark it superseded</Link>
          </p>
        ) : null}
        <TaskCloseForm action={closeQuestAction} slug={project.slug} taskId={task.id} expected={closeExpectedFields(task)} />
      </>
    );
  }
  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/projects/${project.slug}` },
          { label: 'Quests', href: `/projects/${project.slug}/quests` },
          { label: task.title, href: taskPath },
          { label: 'Close quest' },
        ]}
        meta={<span>rev {task.revision}</span>}
      />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Close quest" sub={task.title} />
        {body}
      </main>
    </>
  );
}
