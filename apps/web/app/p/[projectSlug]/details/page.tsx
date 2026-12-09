import { notFound } from 'next/navigation';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { ProjectDetailsForm } from '../../../../components/tanduna/ProjectDetailsForm';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { detailsExpectedField } from '../../../../lib/project-details-form';
import { saveProjectDetailsAction } from './actions';

/** Name and tagline of a project, for its owners and admins (#158). Everyone else gets the not-found page. */
export default async function ProjectDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const { projectSlug } = await params;
  const { notice } = await searchParams;
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getProjectBySlug(projectSlug, user.id));
  if (!(await app.canEditProjectIdentity(user.id, project.slug))) notFound();
  return (
    <>
      <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Name and tagline' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Name and tagline" sub="How the project reads in Explore, on the quest board and on its page." />
        {notice === 'details-saved' ? (
          <p role="status" className="td-notice mt-6" data-tone="success">
            Saved. Readers see the new name and tagline now.
          </p>
        ) : null}
        <ProjectDetailsForm
          key={detailsExpectedField(project)}
          action={saveProjectDetailsAction}
          slug={project.slug}
          initial={{ name: project.name, tagline: project.tagline }}
          expected={detailsExpectedField(project)}
        />
      </main>
    </>
  );
}
