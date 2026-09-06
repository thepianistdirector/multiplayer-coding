import { revalidatePath } from 'next/cache';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { ProjectCreateForm } from '../../../../components/tanduna/ProjectCreateForm';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { publicRepositoryCandidate } from '../../../../lib/github-connection-handlers';
import { buildGitHubAppInstallUrl } from '../../../../lib/github-project-connection';
import { loadOrNotFound } from '../../../../lib/not-found';
import { runProjectCreateAction } from '../../../../lib/project-create-action';
import type { ProjectFormState } from '../../../../lib/project-create-form';
import { listActorProjects } from '../../../../lib/scoped';

async function createProjectAction(_previous: ProjectFormState, formData: FormData): Promise<ProjectFormState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const created = await runProjectCreateAction(app, user.id, formData);
  if (created.status !== 'success') return created;
  revalidatePath('/app');
  revalidatePath('/explore');
  revalidatePath(`/p/${created.project.slug}`, 'layout');
  revalidatePath(`/projects/${created.project.slug}`);
  return { status: 'created', projectSlug: created.project.slug, imageDetailsApplied: created.imageDetailsApplied, message: created.message };
}

export default async function NewProject({ searchParams }: { searchParams: Promise<{ github?: string }> }) {
  const user = await requireActor();
  const app = await getApp();
  const [projects, candidates, identity, query] = await Promise.all([
    loadOrNotFound(() => listActorProjects(app, user.id)),
    loadOrNotFound(() => app.listGitHubRepositoryCandidates(user.id, null)),
    loadOrNotFound(() => app.getSourceControlIdentity(user.id)),
    searchParams,
  ]);
  const appSlug = process.env.GITHUB_APP_SLUG?.trim();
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
          sub="Give your project a home for its plan, people and work."
        />
        <ProjectCreateForm action={createProjectAction}
          draftKey={`tanduna:new-project:${user.id}:v1`}
          repositorySetup={{ candidates: candidates.map(publicRepositoryCandidate), identityLogin: identity?.login ?? null,
            installationUrl: appSlug ? buildGitHubAppInstallUrl(appSlug) : null, returnStatus: query.github ?? null }} />
      </main>
    </AppFrame>
  );
}
