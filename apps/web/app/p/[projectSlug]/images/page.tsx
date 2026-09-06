import { ProjectImagesPresentation } from '../../../../components/tanduna/ProjectImagesPresentation';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { organizationProjectsPath, projectDraftKey } from '../../../../lib/organization-project-form';

/**
 * On the creation recovery query the kept draft is read under the key derived
 * from the current actor and the persisted project's organization, never from
 * anything the query names. An `organization` query value is only a hint for the
 * way back: it is looked up and must be the organization the persisted project
 * belongs to, or no link is offered.
 */
export default async function ProjectImagesPage({ params, searchParams }: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ creationRecovered?: string; organization?: string }>;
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
  let organizationProjectsHref: string | null = null;
  if (recovered && project.organizationId && typeof query.organization === 'string' && query.organization.length > 0) {
    try {
      const organization = await app.getOrganization(query.organization, actor.id);
      if (organization.id === project.organizationId) organizationProjectsHref = organizationProjectsPath(organization.slug);
    } catch {
      // Unknown or hidden organization: the recovery page still works, without that way back.
    }
  }
  return <ProjectImagesPresentation project={{ slug: project.slug, name: project.name }} images={images}
    canEdit={capabilities.has('project.configure')} creationRecovered={recovered}
    {...(recovered ? { creationDraftKey: projectDraftKey(actor.id, project.organizationId) } : {})}
    {...(organizationProjectsHref ? { organizationProjectsHref } : {})} />;
}
