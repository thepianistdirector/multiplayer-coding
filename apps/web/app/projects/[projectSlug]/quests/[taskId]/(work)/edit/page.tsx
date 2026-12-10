import Link from 'next/link';
import { TaskSupersessionNotice } from '../../../../../../../components/tanduna/TaskSupersessionNotice';
import { Empty } from '../../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../../../components/tanduna/LocationBar';
import { TaskEditForm } from '../../../../../../../components/tanduna/TaskEditForm';
import { requireActor } from '../../../../../../../lib/actor';
import { getApp } from '../../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../../lib/not-found';
import { initialTaskEditValues } from '../../../../../../../lib/task-edit-form';
import { updateTaskAction } from './actions';
import { taskPublicationFrozen } from '../../../../../../../lib/task-publication-web';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Edit quest' };

export default async function EditTask({ params }: { params: Promise<{ projectSlug: string; taskId: string }> }) {
  const { projectSlug, taskId } = await params;
  const user = await requireActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(projectSlug, taskId, user.id));
  const capabilities = await app.capabilitiesFor(user.id, project);
  const { task: summary } = await app.getScopedTaskView(projectSlug, taskId, user.id);
  const frozen = taskPublicationFrozen(summary.publication, Boolean(task.claim));
  const taskPath = `/projects/${project.slug}/quests/${task.id}`;
  return <>
    <Bar crumbs={[{ label: project.name, href: `/projects/${project.slug}` }, { label: 'Quests', href: `/projects/${project.slug}/quests` }, { label: task.title, href: taskPath }, { label: 'Edit quest' }]} />
    <main className="td-content td-content-narrow">
      <ContentTitle title="Edit quest" sub={`Update the instructions from saved revision ${task.revision}.`} />
      {task.supersession ? <><TaskSupersessionNotice slug={project.slug} supersession={task.supersession} /><Link href={taskPath} className="td-btn">Read preserved quest</Link></> : frozen ? <div className="mt-6"><Empty title={summary.publication?.publicationId ? 'This quest’s text is frozen.' : 'Someone is working on this quest.'} body={summary.publication?.publicationId ? 'It belongs to a quest plan. Post a new quest to change the instructions.' : 'Its text is frozen while it is claimed.'} actions={<Link href={taskPath} className="td-btn td-btn-sm">Back to quest</Link>} /></div> : capabilities.has('task.create') ? <TaskEditForm action={updateTaskAction} slug={project.slug} taskId={task.id} initialValues={initialTaskEditValues(task.revision, task.fields)} textOnly={summary.publication?.state === 'PUBLISHED'} /> : (
        <div className="mt-6"><Empty title="A maintainer can edit this quest." body="Ask a project maintainer to update the instructions." actions={<Link href={taskPath} className="td-btn td-btn-sm">Back to quest</Link>} /></div>
      )}
    </main>
  </>;
}
