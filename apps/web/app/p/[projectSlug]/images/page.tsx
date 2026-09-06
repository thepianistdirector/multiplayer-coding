import { ProjectImagesPresentation } from '../../../../components/tanduna/ProjectImagesPresentation';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';

export default async function ProjectImagesPage({ params, searchParams }: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ creationRecovered?: string }>;
}) {
  const { projectSlug } = await params;
  const actor = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getProjectBySlug(projectSlug, actor.id));
  const [images, capabilities, query] = await Promise.all([
    loadOrNotFound(() => app.listProjectMedia(projectSlug, actor.id)),
    app.capabilitiesFor(actor.id, project),
    searchParams,
  ]);
  return <ProjectImagesPresentation project={{ slug: project.slug, name: project.name }} images={images}
    canEdit={capabilities.has('project.configure')} creationRecovered={query.creationRecovered === '1'}
    {...(query.creationRecovered === '1' ? { creationDraftKey: `tanduna:new-project:${actor.id}:v1` } : {})} />;
}
