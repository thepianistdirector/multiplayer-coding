import Link from 'next/link';
import { Empty } from '../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import { TaskCloseForm } from '../../../../../../components/tanduna/TaskCloseForm';
import { TaskSupersessionNotice } from '../../../../../../components/tanduna/TaskSupersessionNotice';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { closeExpectedFields, questCanBeClosed } from '../../../../../../lib/task-close-form';
import { closeQuestAction } from './actions';

/** Takes an open quest off the board when no newer plan replaces it. */
export default async function CloseQuestPage({ params }: { params: Promise<{ projectSlug: string; taskId: string }> }) {
  const { projectSlug, taskId } = await params;
  const user = await requireActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(projectSlug, taskId, user.id));
  const { task: summary } = await loadOrNotFound(() => app.getScopedTaskView(projectSlug, taskId, user.id));
  const canMaintain = (await app.capabilitiesFor(user.id, project)).has('task.create');
  const taskPath = `/p/${project.slug}/tasks/${task.id}`;
  const back = <Link href={taskPath} className="td-btn td-btn-sm">Back to quest</Link>;
  let body;
  if (task.supersession) {
    body = <><TaskSupersessionNotice slug={project.slug} supersession={task.supersession} />{back}</>;
  } else if (!canMaintain) {
    body = <div className="mt-6"><Empty title="A maintainer closes quests." body="Ask a project maintainer if this quest should close." actions={back} /></div>;
  } else if (!questCanBeClosed(task, summary.publication)) {
    body = (
      <div className="mt-6">
        <Empty
          title="This quest stays open."
          body="Only an unclaimed, published quest that nobody has started can close. A draft can be edited instead."
          actions={back}
        />
      </div>
    );
  } else {
    body = (
      <>
        <ul className="td-notice mt-6 list-disc pl-8" data-tone="accent">
          <li>It leaves the board and nobody can claim it.</li>
          <li>Its text stays readable as history, with your reason.</li>
          <li>It never counts as done or shows on anyone&apos;s Record.</li>
        </ul>
        <p className="td-hint mt-3">
          Moving the work into a newer plan instead?{' '}
          {summary.publication?.state === 'LEGACY_UNREVIEWED' && project.visibility === 'PUBLIC' ? (
            <Link className="td-link" href={`${taskPath}/supersede`}>Mark it superseded</Link>
          ) : (
            <>Use <code>tanduna.tasks.supersede</code> through MCP.</>
          )}
        </p>
        <TaskCloseForm action={closeQuestAction} slug={project.slug} taskId={task.id} expected={closeExpectedFields(task)} />
      </>
    );
  }
  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: 'Quests', href: `/p/${project.slug}/tasks` },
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
