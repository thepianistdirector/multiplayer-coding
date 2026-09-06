import type { TaskPublication } from '@multiplayer/server';
import { taskPlanDisplay } from '../../lib/task-plan-display';
import { TaskPublicationPlanView } from './TaskPublicationPlanView';

/**
 * Read-only snapshot returned by the scoped publication read; never links voters to unpublished tasks.
 *
 * Server-side wrapper with the original props. It projects the stored publication into the
 * display-only DTO before the client boundary, so the Flight payload carries the rendered task,
 * wave, hash and review text and nothing else: no publication identity, creator, timestamps,
 * review attempts, request ids or provider evidence. The whole synchronous plan subtree renders
 * inside `TaskPublicationPlanView`, which keeps the hydration mitigation intact.
 */
export function TaskPublicationPlan({ publication, optionLabel, projectSlug }: { publication: TaskPublication; optionLabel: string; projectSlug?: string }) {
  return <TaskPublicationPlanView plan={taskPlanDisplay(publication)} optionLabel={optionLabel} {...(projectSlug === undefined ? {} : { projectSlug })} />;
}
