import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { ProjectBar } from '../../../../components/tanduna/ProjectNav';
import { ReviewQueue } from '../../../../components/tanduna/ReviewQueue';
import { currentActor } from '../../../../lib/actor';
import { navigationViewer } from '../../../../lib/navigation-viewer';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { canManageProject } from '../../../../lib/project-access';
import { readQueuePage } from '../../../../lib/review-queue';

export const metadata: Metadata = { title: 'Project review · Tanduna' };

/** A private workspace. Missing projects and projects the viewer cannot manage look alike. */
export default async function ProjectReview({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams?: Promise<{ after?: string | string[] }>;
}) {
  const user = await currentActor();
  if (!user) notFound();
  const { projectSlug } = await params;
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  if (!(await canManageProject(app, user.id, project))) notFound();
  const after = (await searchParams)?.after;
  const [page, viewer] = await Promise.all([
    readQueuePage((options) => app.listReviewQueuePage(user.id, { ...options, projectId: project.id }), after),
    navigationViewer(user),
  ]);
  return (
    <AppFrame
      viewer={viewer}
      subnav={<ProjectBar project={project} canManage />}
    >
      <ReviewQueue items={page.items} projectSlug={project.slug} nextCursor={page.nextCursor} later={page.later} />
    </AppFrame>
  );
}
