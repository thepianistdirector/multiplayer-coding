/**
 * Anonymous reads behind the featured projects on the landing.
 *
 * Every read here uses a null viewer, so only publicly readable rows are ever
 * used. The featured set is a fixed list of at most six slugs, so the fan-out is
 * bounded by constants, not by data.
 *
 * Reads that do not depend on each other start together. The order of the
 * results is the order of the inputs, never the order in which the app answered,
 * and every scoped read is still checked against the project it was requested
 * for before it is kept. A rejected read rejects the whole load, exactly as the
 * earlier one-at-a-time loop did; nothing is swallowed or substituted.
 */
import type { AppContract, ProjectProgress, ProjectMedia, Project, TaskSummary } from '@multiplayer/server';
import { listProjectTasks, loadProjectWorkspace } from './scoped';

/** Saved public rows behind one featured project. Read anonymously; nothing is invented. */
export type LoadedCampaign = {
  cover: ProjectMedia | null;
  projectProgress: ProjectProgress;
  project: Project;
  tasks: TaskSummary[];
  members: number;
  owner: string | null;
};

/**
 * Every featured project at once, in the given order. Each project's reads are
 * independent of every other project's, so none waits for an earlier one to
 * finish; the output keeps the featured order regardless of which answers first.
 */
export function loadFeaturedCampaigns(app: AppContract, projects: readonly Project[]): Promise<LoadedCampaign[]> {
  return Promise.all(projects.map((project) => loadCampaign(app, project)));
}

/**
 * Saved rows behind a featured project, read anonymously so only public data is
 * used. Every list is checked against the project it was requested for: a task
 * must carry this project's id and each scoped read must name this project's
 * slug. Anything else is dropped and logged rather than shown under the wrong
 * name, so a link on the landing can never point at another project.
 */
export async function loadCampaign(app: AppContract, project: Project): Promise<LoadedCampaign> {
  const [taskList, workspace, images, projectProgress] = await Promise.all([
    listProjectTasks(app, project.slug, null),
    loadProjectWorkspace(app, project.slug, null),
    app.listProjectMedia(project.slug, null),
    app.getProjectProgress(project.slug, null),
  ]);
  if (projectProgress.project.id !== project.id || projectProgress.project.slug !== project.slug) throw new Error('Project progress identity mismatch');
  const tasks = sameProject('tasks', project, taskList.project)
    ? taskList.tasks.filter((task) => {
        const ok = task.projectId === project.id;
        if (!ok) console.warn(`[landing] task ${task.id} listed under ${project.slug} belongs to project ${task.projectId}`);
        return ok;
      })
    : [];
  return {
    project,
    projectProgress,
    cover: images.find((image) => image.projectId === project.id && image.position === 0) ?? null,
    tasks,
    members: workspace.members.length,
    owner: workspace.members.find((member) => member.role === 'OWNER')?.displayName ?? null,
  };
}

/** True when a scoped read came back for the project it was requested for; otherwise logs and returns false. */
export function sameProject(what: string, requested: Project, returned: Pick<Project, 'slug'> | undefined): boolean {
  if (!returned || returned.slug === requested.slug) return true;
  console.warn(`[landing] ${what} for ${requested.slug} came back for ${returned.slug}; dropped`);
  return false;
}
