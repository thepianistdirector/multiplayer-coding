import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../components/tanduna/LocationBar';
import { TaskCreateForm } from '../../../../../components/tanduna/TaskCreateForm';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { readTaskCreateValues, validateTaskCreateValues, type TaskCreateState } from '../../../../../lib/task-create-form';

async function createTaskAction(_previous: TaskCreateState, formData: FormData): Promise<TaskCreateState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const values = readTaskCreateValues(formData);
  const project = await loadOrNotFound(() => app.getPublicProject(slug, user.id));
  // New tasks target the project's connected repository, read here rather than from the form.
  const repository = await app.getProjectRepositoryConnection(project.slug, user.id);
  const validation = validateTaskCreateValues(values, repository?.id ?? null);
  if (!validation.ok) return { status: 'invalid', values, errors: validation.errors };
  const created = await loadOrNotFoundAsync(() => app.createTask(user.id, project.id, validation.fields)).then(
    (task) => ({ ok: true as const, task }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    if (isDomainError(created.error) && created.error.code === 'INVALID_INPUT') {
      return { status: 'rejected', values, message: created.error.message };
    }
    throw created.error;
  }
  await saveApp(app);
  revalidatePath(`/p/${project.slug}/tasks`);
  revalidatePath(`/p/${project.slug}`);
  redirect(`/p/${project.slug}/tasks/${created.task.id}`);
}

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
      <ContentTitle title="New quest" sub="Describe the work and how it will be accepted." />
      {capabilities.has('task.create') ? <TaskCreateForm action={createTaskAction} slug={project.slug} repository={repository?.fullName ?? null} /> : (
        <div className="mt-6"><Empty title="A maintainer can create this quest." body="Ask a project maintainer to add the work."
          actions={<Link href={`/p/${project.slug}/tasks`} className="td-btn td-btn-sm">Back to quests</Link>} /></div>
      )}
    </main>
  </>;
}
