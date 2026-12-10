import Link from 'next/link';
import { Empty } from '../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import { ProjectStoryForm } from '../../../../../../components/tanduna/ProjectStoryForm';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { storyContent } from '../../../../../../lib/project-story-form';
import { updateStoryAction } from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Edit project story' };

export default async function ProjectStoryPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const user = await requireActor();
  const app = await getApp();
  const view = await loadOrNotFound(() => app.getProjectCampaignContent(projectSlug, user.id));
  const canEdit =
    view.project.visibility === 'PUBLIC' &&
    (await app.capabilitiesFor(user.id, view.project)).has('project.configure');
  const images = canEdit ? await loadOrNotFound(() => app.listProjectMedia(projectSlug, user.id)) : [];
  return (
    <>
      <Bar
        crumbs={[
          { label: view.project.name, href: `/projects/${view.project.slug}` },
          { label: 'Edit story' },
        ]}
      />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="Edit project story"
          sub="Update the public description, story sections and related links."
        />
        {canEdit ? (
          <ProjectStoryForm
            slug={view.project.slug}
            images={images}
            initialContent={storyContent(view)}
            action={updateStoryAction}
          />
        ) : (
          <div className="mt-6">
            <Empty
              title="Story editing is unavailable."
              body="People with project editing access can update public stories."
              actions={
                <Link className="td-btn" href={`/projects/${view.project.slug}`}>
                  Back to project
                </Link>
              }
            />
          </div>
        )}
      </main>
    </>
  );
}
