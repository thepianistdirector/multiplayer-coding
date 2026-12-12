import { TASK_STATUSES } from '@multiplayer/domain';
import type { AppContract, ProjectOverviewView, TaskProgressCounts } from '@multiplayer/server';
import type { HumanRoadmapPlan } from '../components/tanduna/HumanRoadmap';
import type { ReadGuard } from './project-presentation-reads';

/** Quests read per published plan, the backend maximum. The quest list has the rest. */
const QUESTS_PER_PLAN = 100;

/** The overview returns all published quests and their live placements in one snapshot. */
function currentPlan(overview: ProjectOverviewView, projectSlug: string): HumanRoadmapPlan {
  const empty = (): TaskProgressCounts => ({ total: 0, done: 0, blocked: 0, active: 0, cancelled: 0 });
  const waves = (overview.questWaves ?? []).map((wave) => ({
    id: wave.key, name: wave.name, progress: empty(),
    ...(wave.startsOn ? { startsOn: wave.startsOn } : {}),
    ...(wave.endsOn ? { endsOn: wave.endsOn } : {}),
  }));
  const unassignedProgress = empty();
  const progress = new Map(waves.map((wave) => [wave.id, wave.progress]));
  const quests: HumanRoadmapPlan['quests'] = [];
  const rows = overview.tasks.filter((task) => task.publication?.state === 'PUBLISHED').sort((a, b) =>
    (a.publication?.roadmapPosition ?? Infinity) - (b.publication?.roadmapPosition ?? Infinity)
    || a.id.localeCompare(b.id));
  for (const task of rows) {
    const waveId = task.publication?.wave?.key ?? null;
    const count = (waveId && progress.get(waveId)) || unassignedProgress;
    if (task.status === 'CANCELLED' || task.supersession) count.cancelled++;
    else {
      count.total++;
      if (task.status === 'DONE') count.done++;
      if (task.status === 'BLOCKED') count.blocked++;
      if (['CLAIMED', 'IN_PROGRESS', 'IN_REVIEW'].includes(task.status)) count.active++;
    }
    quests.push({
      taskId: task.id, waveId, title: task.title, goal: task.goal,
      status: TASK_STATUSES.find((value) => value === task.status) ?? null,
      editedTitle: task.publication?.editedAfterReview ? task.title : null,
      movedTo: task.supersession && task.supersession.kind !== 'closed'
        ? { title: task.supersession.replacementPlanTitle, href: `/projects/${projectSlug}#roadmap-waves` }
        : null,
    });
  }
  return { header: { id: 'current', title: 'Current quests', taskCount: quests.length, unassignedProgress, waves }, quests };
}

/** The saved roadmap and the newest published plans' quests, as the project page lists them. */
export async function loadHumanRoadmap(
  app: Pick<AppContract, 'getProjectRoadmap' | 'listPublishedTaskPlanHeaders' | 'getPublishedTaskPlanTaskPage'>,
  projectSlug: string,
  viewerId: string | null,
  guard: ReadGuard,
  overview?: ProjectOverviewView,
) {
  if (overview?.questWaves) {
    const { roadmap } = await guard(() => app.getProjectRoadmap(projectSlug, viewerId));
    return { roadmap, plans: [currentPlan(overview, projectSlug)] };
  }
  const [{ roadmap }, { plans }] = await Promise.all([
    guard(() => app.getProjectRoadmap(projectSlug, viewerId)),
    guard(() => app.listPublishedTaskPlanHeaders(projectSlug, viewerId, {})),
  ]);
  return {
    roadmap,
    plans: await Promise.all(
      plans.map(async (header): Promise<HumanRoadmapPlan> => {
        const page = await guard(() =>
          app.getPublishedTaskPlanTaskPage(projectSlug, header.id, viewerId, { pageSize: QUESTS_PER_PLAN }),
        );
        return {
          header,
          quests: page.tasks.map(({ task }) => {
            const current = page.currentTasks.find((item) => item.taskId === task.taskId);
            return {
              taskId: task.taskId,
              waveId: 'waveId' in task ? task.waveId : null,
              title: task.fields.title,
              goal: task.fields.goal,
              editedTitle: current?.editedTitle ?? null,
              movedTo: current?.movedTo
                ? { title: current.movedTo.title, href: `/projects/${projectSlug}#roadmap-waves` }
                : null,
              status: current?.status ?? null,
            };
          }),
        };
      }),
    ),
  };
}
