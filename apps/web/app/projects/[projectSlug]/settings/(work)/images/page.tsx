import { ProjectImagesPresentation } from '../../../../../../components/tanduna/ProjectImagesPresentation';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { projectDraftKey } from '../../../../../../lib/project-create-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Project images' };

/**
 * On the creation recovery query the kept draft is read under the key derived
 * from the current actor, never from anything the query names.
 */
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
  const recovered = query.creationRecovered === '1';
  return <ProjectImagesPresentation project={{ slug: project.slug, name: project.name }} images={images}
    canEdit={capabilities.has('project.configure')} creationRecovered={recovered}
    {...(recovered ? { creationDraftKey: projectDraftKey(actor.id) } : {})} />;
}
