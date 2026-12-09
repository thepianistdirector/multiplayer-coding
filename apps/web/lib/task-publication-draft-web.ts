import type {
  SaveTaskPublicationDraftInput,
  TaskPublication,
  TaskPublicationDraft,
} from '@multiplayer/server';

export type DraftPlanInput = SaveTaskPublicationDraftInput['plan'];
export type EditableWave = DraftPlanInput['waves'][number] & { key: string };
export type EditableTaskPlan = Omit<DraftPlanInput, 'waves'> & { waves: EditableWave[] };
export type TaskDraftRead = {
  draft: TaskPublicationDraft | null;
  publication: TaskPublication | null;
  pollStatus: string;
};
export type TaskDraftResponse<T> = { ok: true; value: T } | { ok: false; error: string };

export async function requireTaskDraftResult<T>(
  response: Promise<TaskDraftResponse<T>>,
): Promise<T> {
  const result = await response;
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
export function editableTaskPlan(plan?: DraftPlanInput, initialTaskId?: string): EditableTaskPlan {
  return plan
    ? {
        optionKey: plan.optionKey, unassignedTaskIds: [...plan.unassignedTaskIds], dependencies: structuredClone(plan.dependencies),
        waves: plan.waves.map((wave, index) => ({
          ...structuredClone(wave),
          key: wave.id ?? `loaded-${index}`,
        })),
      }
    : {
        optionKey: null,
        waves: [],
        unassignedTaskIds: initialTaskId ? [initialTaskId] : [],
        dependencies: [],
      };
}
export function savedTaskPlanInput(plan: EditableTaskPlan): DraftPlanInput {
  return {
    optionKey: plan.optionKey, unassignedTaskIds: [...plan.unassignedTaskIds], dependencies: structuredClone(plan.dependencies),
    waves: plan.waves.map(({ key: _key, ...wave }) => structuredClone(wave)),
  };
}
export function selectedPlanTasks(plan: DraftPlanInput): string[] {
  return [...plan.waves.flatMap((wave) => wave.taskIds), ...plan.unassignedTaskIds];
}
export function movePlanWave(
  plan: EditableTaskPlan,
  key: string,
  direction: -1 | 1,
): EditableTaskPlan {
  const next = structuredClone(plan),
    index = next.waves.findIndex((wave) => wave.key === key),
    other = index + direction;
  if (index >= 0 && other >= 0 && other < next.waves.length)
    [next.waves[index], next.waves[other]] = [next.waves[other]!, next.waves[index]!];
  return next;
}
export function assignPlanTask(
  plan: EditableTaskPlan,
  taskId: string,
  key: string,
): EditableTaskPlan {
  const next = structuredClone(plan);
  const target = key
    ? next.waves.find((wave) => wave.key === key)?.taskIds
    : next.unassignedTaskIds;
  if (!target) return next;
  for (const ids of [...next.waves.map((wave) => wave.taskIds), next.unassignedTaskIds]) {
    const index = ids.indexOf(taskId);
    if (index >= 0) ids.splice(index, 1);
  }
  target.push(taskId);
  return next;
}
export function removePlanTask(plan: EditableTaskPlan, taskId: string): EditableTaskPlan {
  const next = structuredClone(plan);
  next.waves.forEach((wave) => {
    wave.taskIds = wave.taskIds.filter((id) => id !== taskId);
  });
  next.unassignedTaskIds = next.unassignedTaskIds.filter((id) => id !== taskId);
  next.dependencies = next.dependencies
    .filter((row) => row.taskId !== taskId)
    .map((row) => ({
      ...row,
      dependsOnTaskIds: row.dependsOnTaskIds.filter((id) => id !== taskId),
    }));
  return next;
}
export function movePlanTask(
  plan: EditableTaskPlan,
  taskId: string,
  direction: -1 | 1,
): EditableTaskPlan {
  const next = structuredClone(plan);
  const ids = [...next.waves.map((wave) => wave.taskIds), next.unassignedTaskIds].find((group) =>
    group.includes(taskId),
  );
  if (ids) {
    const index = ids.indexOf(taskId),
      other = index + direction;
    if (other >= 0 && other < ids.length) [ids[index], ids[other]] = [ids[other]!, ids[index]!];
  }
  return next;
}
export function removePlanWave(plan: EditableTaskPlan, key: string): EditableTaskPlan {
  const next = structuredClone(plan),
    wave = next.waves.find((wave) => wave.key === key);
  if (wave) {
    next.unassignedTaskIds.push(...wave.taskIds);
    next.waves = next.waves.filter((wave) => wave.key !== key);
  }
  return next;
}
export function taskPlanProblem(plan: DraftPlanInput, submitting = false): string | null {
  if (plan.waves.some((wave) => !wave.name.trim() || wave.name.trim().length > 80))
    return 'Give each wave a name of 1–80 characters.';
  if (plan.waves.length > 32) return 'A plan can contain at most 32 named waves.';
  if (selectedPlanTasks(plan).length > 1000) return 'A plan can contain at most 1,000 quests.';
  if (submitting && !plan.optionKey)
    return 'Choose and save the exact poll option before submission.';
  if (submitting && !selectedPlanTasks(plan).length)
    return 'Add and save at least one draft quest before submission.';
  if (submitting && plan.waves.some((wave) => wave.taskIds.length === 0))
    return 'Assign quests to each named wave, or remove empty waves, then save before submission.';
  return null;
}
