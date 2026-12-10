import { notFound } from 'next/navigation';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import { ProjectCategoryForm } from '../../../../../../components/tanduna/ProjectCategoryForm';
import { ProjectDetailsForm } from '../../../../../../components/tanduna/ProjectDetailsForm';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { detailsExpectedField } from '../../../../../../lib/project-details-form';
import { saveProjectCategoryAction, saveProjectDetailsAction } from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Name and category' };

/** Name, tagline (#158) and category (#162) of a project, for its owners and admins. Everyone else gets the not-found page. */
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
      <Bar crumbs={[{ label: project.name, href: `/projects/${project.slug}` }, { label: 'Name and category' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Name and category" sub="How the project reads in the project list, on the quest board and on its page." />
        {notice === 'details-saved' ? (
          <p role="status" className="td-notice mt-6" data-tone="success">
            Saved. Readers see the new name and tagline now.
          </p>
        ) : null}
        {notice === 'category-saved' ? (
          <p role="status" className="td-notice mt-6" data-tone="success">
            Saved. The project list and the quest board use the new category now.
          </p>
        ) : null}
        <section className="td-section mt-8" aria-labelledby="details-identity-title">
          <div className="td-section-head">
            <h2 id="details-identity-title">Name and tagline</h2>
          </div>
          <ProjectDetailsForm
            key={detailsExpectedField(project)}
            action={saveProjectDetailsAction}
            slug={project.slug}
            initial={{ name: project.name, tagline: project.tagline }}
            expected={detailsExpectedField(project)}
          />
        </section>
        <section className="td-section mt-10" aria-labelledby="details-category-title">
          <div className="td-section-head">
            <h2 id="details-category-title">Category</h2>
          </div>
          <ProjectCategoryForm key={JSON.stringify(project.category)} action={saveProjectCategoryAction} slug={project.slug} saved={project.category} />
        </section>
      </main>
    </>
  );
}
