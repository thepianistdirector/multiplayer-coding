import { revalidatePath } from 'next/cache';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { ProjectCreateForm } from '../../../../components/tanduna/ProjectCreateForm';
import { ProjectCreationReturn } from '../../../../components/tanduna/ProjectCreationReturn';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { publicRepositoryCandidate } from '../../../../lib/github-connection-handlers';
import { buildGitHubAppInstallUrl } from '../../../../lib/github-project-connection';
import { loadOrNotFound } from '../../../../lib/not-found';
import { projectDraftKey } from '../../../../lib/organization-project-form';
import { runProjectCreateAction } from '../../../../lib/project-create-action';
import type { ProjectFormState } from '../../../../lib/project-create-form';
import { classifyCallbackQuery } from '../../../../lib/project-creation-return';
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

/**
 * The personal New route. It is also where every project-creation GitHub callback
 * lands: with any `attempt` present in the query only the continuation is
 * rendered, which resolves the personal or organization New route from the
 * per-tab record for the current actor and replaces the location. A present but
 * malformed attempt fails closed there too. Only the absence of an attempt shows
 * the form.
 */
export default async function NewProject({ searchParams }: { searchParams: Promise<{ github?: string; attempt?: string }> }) {
  const user = await requireActor('/app/projects/new');
  const app = await getApp();
  const [projects, query] = await Promise.all([loadOrNotFound(() => listActorProjects(app, user.id)), searchParams]);
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );
  const callback = classifyCallbackQuery(query);
  if (callback.kind !== 'absent') {
    return (
      <AppFrame viewer={viewer} sidebar={nav}>
        <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'New' }]} />
        <main className="td-content td-content-narrow">
          <ContentTitle title="New" />
          <ProjectCreationReturn
            attempt={callback.kind === 'attempt' ? callback.attempt : null}
            status={callback.kind === 'attempt' ? callback.status : 'failed'}
            actorId={user.id}
          />
        </main>
      </AppFrame>
    );
  }

  const [candidates, identity] = await Promise.all([
    loadOrNotFound(() => app.listGitHubRepositoryCandidates(user.id, null)),
    loadOrNotFound(() => app.getSourceControlIdentity(user.id)),
  ]);
  const appSlug = process.env.GITHUB_APP_SLUG?.trim();

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'New project' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="New project"
          sub="Give your project a home for its plan, people and work."
        />
        <ProjectCreateForm action={createProjectAction}
          actorId={user.id}
          draftKey={projectDraftKey(user.id, null)}
          repositorySetup={{ candidates: candidates.map(publicRepositoryCandidate), identityLogin: identity?.login ?? null,
            installationUrl: appSlug ? buildGitHubAppInstallUrl(appSlug) : null, returnStatus: query.github ?? null }} />
      </main>
    </AppFrame>
  );
}
