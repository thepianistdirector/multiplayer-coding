import { notFound } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { ProjectNeeds } from '../../../../components/tanduna/ProjectNeeds';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { firstParam } from '../../../../lib/campaign-discovery';
import { loadOrNotFound } from '../../../../lib/not-found';
import type { ProjectNeedStatus } from '@multiplayer/server';
import { projectNeedAction } from './actions';

async function loadNeedsNavigation<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await loadOrNotFound(read);
  } catch (error) {
    if (isDomainError(error) && error.code === 'INVALID_INPUT') notFound();
    throw error;
  }
}

export default async function ProjectNeedsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ projectSlug }, query, actor, app] = await Promise.all([
    params,
    searchParams,
    currentActor(),
    getApp(),
  ]);
  const viewer = actor?.id ?? null;
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, viewer));
  const canEdit = actor
    ? (await app.capabilitiesFor(actor.id, project)).has('project.configure')
    : false;
  const requested = firstParam(query.status).toUpperCase();
  const status = (
    canEdit && ['OPEN', 'FILLED', 'CLOSED', 'ALL'].includes(requested) ? requested : 'OPEN'
  ) as ProjectNeedStatus | 'ALL';
  const after = firstParam(query.after);
  const edit = canEdit ? firstParam(query.edit) : '';
  const [page, selected] = await Promise.all([
    loadNeedsNavigation(() =>
      app.listProjectNeeds(projectSlug, viewer, { status, limit: 25, ...(after ? { after } : {}) }),
    ),
    edit
      ? loadNeedsNavigation(() => app.getProjectNeed(projectSlug, edit, viewer))
      : Promise.resolve(null),
  ]);
  return (
    <>
      <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Needs' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="Project needs"
          sub="Specific ways to contribute, saved by the project’s editors."
        />
        <ProjectNeeds
          key={project.slug}
          slug={project.slug}
          actorId={actor?.id ?? null}
          canEdit={canEdit}
          page={page}
          selected={selected}
          status={status}
          after={after}
          action={projectNeedAction}
        />
      </main>
    </>
  );
}
