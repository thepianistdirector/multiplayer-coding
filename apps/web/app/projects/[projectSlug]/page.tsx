import { projectProgressDisplay } from '../../../lib/project-progress';
import { PublicProjectPresentation } from '../../../components/tanduna/PublicProjectPresentation';
import { revalidatePath } from 'next/cache';
import { saveProjectFollow, type ProjectFollowState } from '../../../lib/project-follow';
import { roleLabel } from '../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { loadProjectPresentationReads } from '../../../lib/project-presentation-reads';
import { listPublicProjectOverview } from '../../../lib/scoped';

async function follow(previous: ProjectFollowState, formData: FormData) {
  'use server';
  return saveProjectFollow(previous, formData, {
    actorId: async () => (await requireActor()).id,
    app: getApp,
    persist: saveApp,
    revalidate: (slug) => {
      revalidatePath(`/projects/${slug}`);
      revalidatePath('/app');
    },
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
  revalidatePath(`/p/${project.slug}`, 'layout');
  revalidatePath('/app');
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
  const { project, tasks, releases } = await loadOrNotFound(() =>
    listPublicProjectOverview(app, projectSlug, viewerId),
  );
  // Only after the overview has authorized the viewer. The saved campaign story
  // sections come from the existing scoped content read, with the same viewer and
  // not-found handling. The optional cover stays unrendered here. The independent
  // reads start together; the capacity preview follows the proposal list.
  const { channels, members, proposals, storySections, links, repository, images, capacityProposal, following, projectProgress, needs } =
    await loadProjectPresentationReads({
      app,
      projectSlug,
      project,
      viewerId,
      guard: (fn) => loadOrNotFound(fn),
    });
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  return <PublicProjectPresentation
    viewer={viewer}
    isMember={membership !== null}
    following={following}
    join={join}
    follow={follow}
    campaign={{
      needs,
      publishedProgress: projectProgressDisplay(projectProgress),
      images,
      repository: repository ? { htmlUrl: repository.htmlUrl, fullName: repository.fullName, licenseSpdx: repository.licenseSpdx } : null,
      project, tasks, releases, proposals, members, channels, storySections, relatedLinks: links, capacityProposal,
      membershipLabel: membership ? (membership.role === 'MEMBER' ? 'Member' : `Member · ${roleLabel(membership.role)}`) : null,
      joinHint: membership ? null : user ? 'Joining is free and gives you a vote.' : null,
    }}
  />;
}
