import { loadTaskPrerequisites } from '../../../../../lib/task-prerequisites';
import { SiteFrame } from '../../../../../components/tanduna/Frame';
import { PublicTaskBrief } from '../../../../../components/tanduna/PublicTaskBrief';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';

/**
 * Public task detail: /projects/:projectSlug/tasks/:taskId. Reads the saved project
 * and full task through the scoped contract with the current viewer, so private,
 * forbidden and missing tasks collapse to the ordinary 404. The workspace execution
 * surface at /p/:projectSlug/tasks/:taskId is separate and unchanged.
 */
export default async function PublicTaskPage({
  params,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
}) {
  const { projectSlug, taskId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() =>
    app.getScopedTask(projectSlug, taskId, user?.id ?? null),
  );
  const { task: summary } = await loadOrNotFound(() => app.getScopedTaskView(projectSlug, taskId, user?.id ?? null));
  const prerequisites = await loadTaskPrerequisites(app, project.slug, summary.publication?.dependsOnTaskIds ?? [], user?.id ?? null);
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  return (
    <SiteFrame viewer={viewer}>
      <PublicTaskBrief project={project} task={task} publication={summary.publication ?? null} prerequisites={prerequisites} />
    </SiteFrame>
  );
}
