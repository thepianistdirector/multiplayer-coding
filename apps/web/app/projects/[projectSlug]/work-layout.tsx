import { AppFrame } from '../../../components/tanduna/Frame';
import { ProjectBar } from '../../../components/tanduna/ProjectNav';
import { currentActor } from '../../../lib/actor';
import { navigationViewer } from '../../../lib/navigation-viewer';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { canManageProject } from '../../../lib/project-access';
import { loadProjectWorkspace } from '../../../lib/scoped';
import type { Metadata } from 'next';
import { pageTitle, publicMetadata } from '../../../lib/page-title';

export async function generateMetadata({ params }: { params: Promise<{ projectSlug: string }> }): Promise<Metadata> {
  const { projectSlug } = await params;
  const { title } = await publicMetadata(async (app) => ({ title: pageTitle((await app.getPublicProject(projectSlug, null)).name) }));
  const site = typeof title === 'string' ? title : pageTitle();
  return { title: { default: site, template: `%s · ${site}` } };
}

/**
 * Chrome for a project’s work pages: the top bar, the project bar with its
 * sections, and a sheet where each page renders its own location bar.
 */
export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  // Private, forbidden and missing projects collapse to the same 404 before anything renders.
  const { project } = await loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, user?.id ?? null));
  const [canManage, viewer] = await Promise.all([canManageProject(app, user?.id ?? null, project), navigationViewer(user)]);

  return (
    <AppFrame viewer={viewer} subnav={<ProjectBar project={project} canManage={canManage} />}>
      {children}
    </AppFrame>
  );
}
