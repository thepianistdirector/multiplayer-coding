import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import type { AppContract, ProposalSummary, ScopedProposalView } from '@multiplayer/server';
import { ProjectFollow } from '../../../components/tanduna/ProjectFollow';
import { saveProjectFollow, type ProjectFollowState } from '../../../lib/project-follow';
import { CampaignProject } from '../../../components/tanduna/CampaignProject';
import { SiteFrame } from '../../../components/tanduna/Frame';
import { SubmitButton } from '../../../components/tanduna/SubmitButton';
import { isOpenProposal, isPublicProject, roleLabel } from '../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import {
  getProjectCampaignContent,
  getScopedProposalView,
  listProjectProposals,
  listPublicProjectOverview,
  loadProjectWorkspace,
} from '../../../lib/scoped';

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

function hasPlanningEstimate(view: ScopedProposalView): boolean {
  return view.options.some(
    (option) => option.estimatedTokens !== null || option.estimatedDeveloperMinutes !== null,
  );
}

async function loadCapacityProposal(
  app: AppContract,
  projectSlug: string,
  proposals: ProposalSummary[],
  viewerId: string | null,
): Promise<ScopedProposalView | null> {
  let fallback: ScopedProposalView | null = null;
  const openProposals = [...proposals].reverse().filter((proposal) => isOpenProposal(proposal.status));
  for (const proposal of openProposals.slice(0, 6)) {
    const detail = await loadOrNotFound(() => getScopedProposalView(app, projectSlug, proposal.id, viewerId));
    fallback ??= detail;
    if (hasPlanningEstimate(detail)) return detail;
  }
  return fallback;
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
  // The saved campaign story sections come from the existing scoped content read,
  // with the same viewer and not-found handling. Cover and links stay unrendered here.
  const [{ channels, members }, { proposals }, { storySections }] = await Promise.all([
    loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, viewerId)),
    loadOrNotFound(() => listProjectProposals(app, projectSlug, viewerId)),
    loadOrNotFound(() => getProjectCampaignContent(app, projectSlug, viewerId)),
  ]);
  const repository = await loadOrNotFound(() => app.getProjectRepositoryConnection(projectSlug, viewerId));
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  // Every public project gets the public presentation and its theoretical proposal
  // preview, whatever its kind or license; that presentation is not a crowdfunding
  // claim. Unlisted and private projects a member can open keep the plain layout.
  const isPublic = isPublicProject(project);
  const capacityProposal = isPublic
    ? await loadCapacityProposal(app, project.slug, proposals, viewerId)
    : null;
  const following = isPublic && viewerId
    ? await app.isFollowingProject(viewerId, project.id)
    : false;
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const workspaceHref = `/p/${project.slug}`;
  const actions = membership ? (
    <Link href={workspaceHref} className="td-btn td-btn-primary td-btn-lg">
      Open workspace
    </Link>
  ) : user ? (
    <>
      <Link href={workspaceHref} className="td-btn td-btn-ghost td-btn-lg">
        Open workspace
      </Link>
      <form action={join}>
        <input type="hidden" name="slug" value={project.slug} />
        <SubmitButton pendingLabel="Joining…">Join for free</SubmitButton>
      </form>
    </>
  ) : (
    <>
      <Link href={workspaceHref} className="td-btn td-btn-ghost td-btn-lg">
        Open workspace
      </Link>
      <Link href="/auth/sign-in" className="td-btn td-btn-primary td-btn-lg">
        Sign in to join
      </Link>
    </>
  );

  return (
    <SiteFrame viewer={viewer}>
      <CampaignProject
        repository={repository ? { htmlUrl: repository.htmlUrl, fullName: repository.fullName, licenseSpdx: repository.licenseSpdx } : null}
        project={project}
        tasks={tasks}
        releases={releases}
        proposals={proposals}
        members={members}
        channels={channels}
        storySections={storySections}
        capacityProposal={capacityProposal}
        membershipLabel={membership ? `Member as ${roleLabel(membership.role)}` : null}
        actions={
          <>
            {actions}
            <Link className="td-btn td-btn-sm" href={`/projects/${project.slug}/roadmap`}>Published task plans</Link>
            {isPublic && user ? (
              <ProjectFollow key={project.id} action={follow} slug={project.slug} following={following} />
            ) : isPublic ? (
              <Link href="/auth/sign-in" className="td-btn td-btn-ghost td-btn-lg">
                Sign in to follow
              </Link>
            ) : null}
          </>
        }
        joinHint={
          membership
            ? null
            : user
              ? 'Joining is free and gives you the Member role, which can discuss, propose and vote. Maintainers grant further roles.'
              : 'Joining is free. You can read the story, proposals and tasks without an account.'
        }
      />
    </SiteFrame>
  );
}
