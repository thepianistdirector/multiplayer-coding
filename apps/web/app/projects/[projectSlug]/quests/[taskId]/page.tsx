import { loadTaskPrerequisites } from '../../../../../lib/task-prerequisites';
import { SiteFrame } from '../../../../../components/tanduna/Frame';
import { ProjectBar } from '../../../../../components/tanduna/ProjectNav';
import { canManageProject } from '../../../../../lib/project-access';
import { PublicTaskBrief } from '../../../../../components/tanduna/PublicTaskBrief';
import { currentActor } from '../../../../../lib/actor';
import { navigationViewer } from '../../../../../lib/navigation-viewer';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { QuestGauntlet, gauntletNotice } from '../../../../../components/tanduna/QuestGauntlet';
import { rerunGauntletAction, saveGauntletRulesAction } from './gauntlet-actions';
import { PublicQuestClaim } from '../../../../../components/tanduna/PublicQuestClaim';
import { publicClaimState, questRepositoryLinks } from '../../../../../lib/public-quest-claim';
import { questOutcome } from '../../../../../lib/quest-outcome';
import { publicClaimAction, publicReleaseAction } from './claim-action';
import { QuestControls, QuestNotice, QuestPublishForm } from '../../../../../components/tanduna/QuestControls';
import { questControls } from '../../../../../lib/quest-controls';
import { markDoneAction, modelRequirementAction, publishAction, releaseAction } from './actions';
import type { Metadata } from 'next';
import { pageTitle, publicMetadata } from '../../../../../lib/page-title';

export async function generateMetadata({ params }: { params: Promise<{ projectSlug: string; taskId: string }> }): Promise<Metadata> {
  const { projectSlug, taskId } = await params;
  return publicMetadata(async (app) => {
    const { project, task } = await app.getScopedTask(projectSlug, taskId, null);
    return { title: pageTitle(task.title, project.name), description: task.fields.goal || undefined };
  });
}

/**
 * The quest page: /projects/:projectSlug/quests/:taskId, for visitors, contributors and
 * maintainers alike. Reads the saved project and full task through the scoped contract with
 * the current viewer, so private, forbidden and missing tasks collapse to the ordinary 404.
 */
export default async function PublicTaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, taskId } = await params;
  const query = await searchParams;
  const user = await currentActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() =>
    app.getScopedTask(projectSlug, taskId, user?.id ?? null),
  );
  const { task: summary, pledges, claimVersion } = await loadOrNotFound(() => app.getScopedTaskView(projectSlug, taskId, user?.id ?? null));
  const prerequisites = await loadTaskPrerequisites(app, project.slug, summary.publication?.dependsOnTaskIds ?? [], user?.id ?? null);
  const gauntlet = await loadOrNotFound(() => app.getQuestGauntlet(project.slug, task.id, user?.id ?? null));
  // An unreadable connection only means the page cannot name the repository.
  const connection = await app.getProjectRepositoryConnection(project.slug, user?.id ?? null).catch(() => null);
  const { repository, mergedHref } = questRepositoryLinks(
    connection, project.id, task.fields.repositoryId, task.completion?.pullNumber ?? null,
  );
  const questUrl = new URL(`/projects/${project.slug}/quests/${task.id}`, process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').href;
  const claimState = await publicClaimState({
    app,
    projectSlug: project.slug,
    task: summary,
    publicationState: summary.publication?.state ?? null,
    prerequisites,
    viewerId: user?.id ?? null,
    repositoryMatched: repository !== null,
    questPath: `/projects/${project.slug}/quests/${task.id}`,
    justClaimed: query.claim === 'claimed',
  });
  const controls = await questControls({ app, project, task, publication: summary.publication ?? null, pledgeCount: pledges.length, viewerId: user?.id ?? null });
  const [canManage, viewer, outcome] = await Promise.all([
    canManageProject(app, user?.id ?? null, project),
    navigationViewer(user),
    questOutcome({
      app, taskId: task.id, projectSlug: project.slug, repository,
      done: task.status === 'DONE' && !task.completion && !task.supersession && summary.status === 'DONE' && !summary.supersession,
      publicProject: project.visibility === 'PUBLIC' && project.status !== 'DRAFT',
      published: summary.publication?.state === 'PUBLISHED',
      claimant: summary.claim?.username ?? null,
      merged: gauntlet.activity.merged,
      pulls: gauntlet.pulls,
    }),
  ]);
  const ended = task.status === 'DONE' || task.status === 'CANCELLED' || Boolean(task.supersession);
  // A bookmarked redirect can predate the merge.
  const staleNotice = (ended && (query.notice === 'released' || query.notice === 'published')) ||
    (query.notice === 'done' && (task.status !== 'DONE' || !task.completion));
  return (
    <SiteFrame viewer={viewer} subnav={<ProjectBar project={project} canManage={canManage} />}>
      <PublicTaskBrief
        key={task.id}
        project={project}
        task={task}
        publication={summary.publication ?? null}
        prerequisites={prerequisites}
        size={{ sizeClass: gauntlet.settings.maxChangedLines === null ? gauntlet.settings.sizeClass : null, budget: gauntlet.budget }}
        pulls={gauntlet.pulls}
        activity={gauntlet.activity}
        repository={repository}
        mergedHref={mergedHref}
        outcome={outcome}
        notice={staleNotice ? null : <QuestNotice notice={query.notice} />}
        holding={claimState?.kind === 'claimed' && claimState.mine}
        claimKind={claimState?.kind ?? null}
        publish={controls?.publish ? <QuestPublishForm slug={project.slug} taskId={task.id} action={publishAction} /> : null}
        controls={
          controls ? (
            <QuestControls
              controls={controls}
              claimVersion={claimVersion}
              slug={project.slug}
              taskId={task.id}
              requirement={task.modelRequirement ?? null}
              hasPlanningRequirements={Boolean(task.planningRequirements)}
              markDoneAction={markDoneAction}
              releaseAction={releaseAction}
              modelAction={modelRequirementAction}
            />
          ) : null
        }
        claim={
          claimState && (!ended || claimState.kind === 'history') ? (
            <PublicQuestClaim
              state={claimState}
              slug={project.slug}
              taskId={task.id}
              action={publicClaimAction}
              releaseAction={publicReleaseAction}
              justReleased={query.claim === 'released'}
            />
          ) : null
        }
        gauntlet={
          <QuestGauntlet
            view={gauntlet}
            projectSlug={project.slug}
            taskId={task.id}
            questUrl={questUrl}
            allowedPaths={task.fields.allowedPaths}
            notice={gauntletNotice(query.gauntlet)}
            saveAction={saveGauntletRulesAction}
            rerunAction={rerunGauntletAction}
          />
        }
      />
    </SiteFrame>
  );
}
