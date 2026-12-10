import { loadTaskPrerequisites } from '../../../../../lib/task-prerequisites';
import { SiteFrame } from '../../../../../components/tanduna/Frame';
import { PublicTaskBrief } from '../../../../../components/tanduna/PublicTaskBrief';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { QuestGauntlet, gauntletNotice } from '../../../../../components/tanduna/QuestGauntlet';
import { rerunGauntletAction, saveGauntletRulesAction } from './gauntlet-actions';
import { PublicQuestClaim } from '../../../../../components/tanduna/PublicQuestClaim';
import { publicClaimState } from '../../../../../lib/public-quest-claim';
import { publicClaimAction, publicReleaseAction } from './claim-action';

/**
 * Public task detail: /projects/:projectSlug/tasks/:taskId. Reads the saved project
 * and full task through the scoped contract with the current viewer, so private,
 * forbidden and missing tasks collapse to the ordinary 404. The workspace execution
 * surface at /p/:projectSlug/tasks/:taskId is separate and unchanged.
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
  const { task: summary } = await loadOrNotFound(() => app.getScopedTaskView(projectSlug, taskId, user?.id ?? null));
  const prerequisites = await loadTaskPrerequisites(app, project.slug, summary.publication?.dependsOnTaskIds ?? [], user?.id ?? null);
  const gauntlet = await loadOrNotFound(() => app.getQuestGauntlet(project.slug, task.id, user?.id ?? null));
  // An unreadable connection only means the page cannot name the repository.
  const connection = await app.getProjectRepositoryConnection(project.slug, user?.id ?? null).catch(() => null);
  const questUrl = new URL(`/projects/${project.slug}/tasks/${task.id}`, process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').href;
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const claimState = await publicClaimState({
    app,
    projectSlug: project.slug,
    task: summary,
    publicationState: summary.publication?.state ?? null,
    prerequisites,
    viewerId: user?.id ?? null,
    questPath: `/projects/${project.slug}/tasks/${task.id}`,
    justClaimed: query.claim === 'claimed',
  });
  return (
    <SiteFrame viewer={viewer}>
      <PublicTaskBrief
        project={project}
        task={task}
        publication={summary.publication ?? null}
        prerequisites={prerequisites}
        size={{ sizeClass: gauntlet.settings.maxChangedLines === null ? gauntlet.settings.sizeClass : null, budget: gauntlet.budget }}
        pulls={gauntlet.pulls}
        repository={connection && task.fields.repositoryId === connection.id ? { fullName: connection.fullName, htmlUrl: connection.htmlUrl } : null}
        claim={
          claimState ? (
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

