import type { AppContract } from '@multiplayer/server';
import type { HumanRoadmapPlan } from '../components/tanduna/HumanRoadmap';
import type { ReadGuard } from './project-presentation-reads';

/** Quests read per published plan, the backend maximum. The quest list has the rest. */
const QUESTS_PER_PLAN = 100;

/** The saved roadmap and the newest published plans' quests, as the project page lists them. */
export async function loadHumanRoadmap(
  app: Pick<AppContract, 'getProjectRoadmap' | 'listPublishedTaskPlanHeaders' | 'getPublishedTaskPlanTaskPage'>,
  projectSlug: string,
  viewerId: string | null,
  guard: ReadGuard,
) {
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
