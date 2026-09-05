import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { ProjectCreateForm } from '../../../../components/tanduna/ProjectCreateForm';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../lib/not-found';
import {
  readProjectFormValues,
  rejectionMessage,
  validateProjectForm,
  type ProjectFormState,
} from '../../../../lib/project-create-form';
import { listActorProjects } from '../../../../lib/scoped';

async function createProjectAction(_previous: ProjectFormState, formData: FormData): Promise<ProjectFormState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const values = readProjectFormValues(formData);
  const validation = validateProjectForm(values);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };
  const created = await loadOrNotFoundAsync(() => app.createProject(user.id, validation.input)).then(
    (project) => ({ ok: true as const, project }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    // A taken address or a plan limit is ordinary feedback; the input is kept for another try.
    if (isDomainError(created.error)) {
      const { reason, message } = rejectionMessage(created.error.code, created.error.message, created.error.details);
      return { status: 'rejected', reason, message, values };
    }
    throw created.error;
  }
  await saveApp(app);
  revalidatePath('/app');
  revalidatePath('/explore');
  redirect(`/p/${created.project.slug}`);
}

export default async function NewProject() {
  const user = await requireActor();
  const app = await getApp();
  const projects = await loadOrNotFound(() => listActorProjects(app, user.id));
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'New project' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="New project"
          sub="Start a public project, or one only members and invited people can open: story, people, proposals and polls, tasks and review. Creating is free, starts no plan and does not publish a token campaign."
        />
        <ProjectCreateForm action={createProjectAction} />
      </main>
    </AppFrame>
  );
}
