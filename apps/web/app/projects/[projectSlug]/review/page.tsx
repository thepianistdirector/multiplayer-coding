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

export const metadata: Metadata = { title: 'Project review · Tanduna' };

/** A private workspace. Missing projects and projects the viewer cannot manage look alike. */
export default async function ProjectReview({ params }: { params: Promise<{ projectSlug: string }> }) {
  const user = await currentActor();
  if (!user) notFound();
  const { projectSlug } = await params;
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  if (!(await canManageProject(app, user.id, project))) notFound();
  const [items, viewer] = await Promise.all([app.listReviewQueue(user.id, project.id), navigationViewer(user)]);
  return (
    <AppFrame
      viewer={viewer}
      subnav={<ProjectBar project={project} canManage />}
    >
      <ReviewQueue items={items} projectSlug={project.slug} />
    </AppFrame>
  );
}
