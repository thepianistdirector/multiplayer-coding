import Link from 'next/link';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../components/tanduna/LocationBar';
import { TaskCreateForm } from '../../../../../components/tanduna/TaskCreateForm';
import { requireActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { createQuestAction } from './actions';

export default async function NewTask({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  const capabilities = await app.capabilitiesFor(user.id, project);
  const repository = await app.getProjectRepositoryConnection(project.slug, user.id);
  return <>
    <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Quests', href: `/p/${project.slug}/tasks` }, { label: 'New quest' }]} />
    <main className="td-content td-content-narrow">
      <ContentTitle title="New quest" sub="Say what to do and how you will know it is done." />
      {capabilities.has('task.create') ? <TaskCreateForm action={createQuestAction} slug={project.slug} repository={repository?.fullName ?? null} /> : (
        <div className="mt-6"><Empty title="A maintainer can create this quest." body="Ask a project maintainer to add the work."
          actions={<Link href={`/p/${project.slug}/tasks`} className="td-btn td-btn-sm">Back to quests</Link>} /></div>
      )}
    </main>
  </>;
}
