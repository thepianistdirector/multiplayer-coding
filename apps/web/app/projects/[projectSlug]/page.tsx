import { loadHumanRoadmap } from '../../../lib/human-roadmap';
import { projectProgressDisplay } from '../../../lib/project-progress';
import { PublicProjectPresentation } from '../../../components/tanduna/PublicProjectPresentation';
import { revalidatePath } from 'next/cache';
import { roleLabel } from '../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../lib/actor';
import { navigationViewer } from '../../../lib/navigation-viewer';
import { getApp, saveApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { canManageProject } from '../../../lib/project-access';
import { loadProjectPresentationReads } from '../../../lib/project-presentation-reads';
import { listPublicProjectOverview } from '../../../lib/scoped';
import type { Metadata } from 'next';
import { pageTitle, publicMetadata } from '../../../lib/page-title';

export async function generateMetadata({ params }: { params: Promise<{ projectSlug: string }> }): Promise<Metadata> {
  const { projectSlug } = await params;
  return publicMetadata(async (app) => {
    const project = await app.getPublicProject(projectSlug, null);
    return { title: pageTitle(project.name), description: project.tagline || undefined };
  });
}

async function join(formData: FormData) {
  'use server';
  const slug = String(formData.get('slug'));
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(slug, user.id));
  await loadOrNotFound(() => app.joinCommunity(user.id, project.id));
  await saveApp(app);
  // Only after the authoritative write. Revalidating here returns the fresh page in the
  // same round trip and drops cached membership views, so the workspace and home read
  // current data on their next visit.
  revalidatePath(`/projects/${project.slug}`);
  revalidatePath(`/projects/${project.slug}`, 'layout');
  revalidatePath('/me');
}

export default async function PublicProjectPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const overview = await loadOrNotFound(() =>
    listPublicProjectOverview(app, projectSlug, viewerId),
  );
  const { project, tasks, availableTaskIds } = overview;
  // Only after the overview has authorized the viewer. The saved campaign story
  // sections come from the existing scoped content read, with the same viewer and
  // not-found handling. The optional cover stays unrendered here. The independent
  // reads start together.
  const [{ members, storySections, links, repository, images, projectProgress }, { roadmap, plans }, viewer] =
    await Promise.all([
      loadProjectPresentationReads({ app, projectSlug, viewerId, guard: (fn) => loadOrNotFound(fn) }),
      loadHumanRoadmap(app, projectSlug, viewerId, (fn) => loadOrNotFound(fn), overview),
      navigationViewer(user),
    ]);
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  return <PublicProjectPresentation
    viewer={viewer}
    isMember={membership !== null}
    canManage={await canManageProject(app, viewerId, project)}
    join={join}
    campaign={{
      asOf: Date.now(),
      publishedProgress: projectProgressDisplay(projectProgress),
      images,
      roadmap,
      plans,
      repository: repository ? { htmlUrl: repository.htmlUrl, fullName: repository.fullName, licenseSpdx: repository.licenseSpdx } : null,
      project, tasks, availableTaskIds, members, storySections, relatedLinks: links,
      membershipLabel: membership ? (membership.role === 'MEMBER' ? 'Member' : `Member · ${roleLabel(membership.role)}`) : null,
      joinHint: membership ? null : user ? 'Joining is free.' : null,
    }}
  />;
}
