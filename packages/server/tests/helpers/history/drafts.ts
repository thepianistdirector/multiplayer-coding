import { validWaveDates, waveDates } from '../../../src/wave-dates.js';
import { planningError } from '../../../src/planning-errors.js';
import type { Task, Proposal } from '../../../src/models.js';
import { createId } from '../../../src/ids.js';
import type { SaveTaskPublicationDraftInput, SubmitTaskPublicationInput, TaskPublicationDraft, TaskPublicationDraftPlan } from './history-types.js';

function invalid(message: string, argument: string, nextTool?: string): never { throw planningError('INVALID_INPUT', message, argument, nextTool); }
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function ids(value: unknown): value is string[] { return Array.isArray(value) && value.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 160); }
export function requireDraftRevision(current: TaskPublicationDraft | null | undefined, expected: number | null, argument = 'expectedRevision'): void {
  if (expected !== null && (!Number.isSafeInteger(expected) || expected < 1)) invalid(`${argument} must be the saved draft revision (a positive integer), or null to create the draft`, argument, 'tanduna.task_plans.get_draft');
  if ((current?.revision ?? null) !== expected) throw planningError('CONFLICT', `The saved roadmap draft is at revision ${current?.revision ?? 'none (no draft saved yet)'}, not ${expected ?? 'none'}. Read it again before saving or submitting.`, argument, 'tanduna.task_plans.get_draft');
}
export function requireEditableDraftPoll(proposal: Proposal, submitted: boolean): void {
  if (submitted || proposal.status !== 'DISCUSSION' || proposal.voteOpenedAt !== null) {
    throw planningError('INVALID_STATE', 'This poll plan is frozen or voting has opened. Create a new poll and task plan.', 'proposalId', 'tanduna.proposals.create');
  }
}
export function draftTaskIds(plan: TaskPublicationDraftPlan): string[] {
  return [...plan.waves.flatMap((wave) => wave.taskIds), ...plan.unassignedTaskIds];
}
export function normalizeDraftPlan(input: SaveTaskPublicationDraftInput['plan'], current?: TaskPublicationDraft | null): TaskPublicationDraftPlan {
  if (!object(input) || !(input.optionKey === null || typeof input.optionKey === 'string' && input.optionKey.length > 0) ||
      !Array.isArray(input.waves) || input.waves.length > 32 || !ids(input.unassignedTaskIds) || !Array.isArray(input.dependencies)) invalid('plan needs optionKey (string or null), waves (at most 32), unassignedTaskIds and dependencies arrays', 'plan');
  const known = new Set(current?.plan.waves.map((wave) => wave.id) ?? []);
  const waves = input.waves.map((wave) => {
    if (!object(wave) || typeof wave.name !== 'string' || !wave.name.trim() || wave.name.trim().length > 80 || !ids(wave.taskIds)) invalid('Each wave needs a name of 1–80 characters and a taskIds array', 'plan.waves');
    if (wave.id !== undefined && (typeof wave.id !== 'string' || !known.has(wave.id))) invalid(`Unknown wave id ${String(wave.id)}: keep the ids returned by the saved draft, or leave id out for a new wave`, 'plan.waves[].id', 'tanduna.task_plans.get_draft');
    const dates = { ...(wave.startsOn == null ? {} : { startsOn: wave.startsOn }), ...(wave.endsOn == null ? {} : { endsOn: wave.endsOn }) };
    if (!validWaveDates(dates)) invalid('Wave dates are optional calendar days written YYYY-MM-DD, and endsOn is not before startsOn', 'plan.waves[].startsOn');
    return { id: wave.id ?? createId('wave'), name: wave.name.trim(), taskIds: [...wave.taskIds], ...waveDates(dates) };
  });
  if (new Set(waves.map((wave) => wave.id)).size !== waves.length) invalid('Wave ids must be distinct', 'plan.waves[].id');
  const all = [...waves.flatMap((wave) => wave.taskIds), ...input.unassignedTaskIds];
  if (all.length > 1000 || new Set(all).size !== all.length) invalid('A task id may appear only once across waves and unassignedTaskIds, at most 1000 tasks', 'plan');
  const dependencies = input.dependencies.map((row) => {
    if (!object(row) || typeof row.taskId !== 'string' || !all.includes(row.taskId) || !ids(row.dependsOnTaskIds) ||
        new Set(row.dependsOnTaskIds).size !== row.dependsOnTaskIds.length || row.dependsOnTaskIds.some((id) => id === row.taskId || !all.includes(id))) invalid('Each dependency names a task in this plan and other tasks of the plan it depends on, without repeats', 'plan.dependencies');
    return { taskId: row.taskId, dependsOnTaskIds: [...row.dependsOnTaskIds] };
  });
  if (new Set(dependencies.map((row) => row.taskId)).size !== dependencies.length) invalid('Give each task at most one dependency row', 'plan.dependencies');
  return { optionKey: input.optionKey, waves, unassignedTaskIds: [...input.unassignedTaskIds], dependencies,
    ...(current?.plan.correctionSource ? { correctionSource: structuredClone(current.plan.correctionSource) } : {}) };
}
export function requireDraftTasks(plan: TaskPublicationDraftPlan, projectId: string, tasks: readonly Task[], state: (id: string) => { state: string; publicationId: string | null } | undefined): void {
  for (const id of draftTaskIds(plan)) {
    const field = plan.unassignedTaskIds.includes(id) ? 'plan.unassignedTaskIds' : 'plan.waves[].taskIds';
    const task = tasks.find((task) => task.id === id && task.projectId === projectId);
    if (!task) throw planningError('NOT_FOUND', `Task ${id} is not in this project`, field, 'tanduna.quests.list');
    const entry = state(id);
    if (!entry || entry.state !== 'DRAFT' || entry.publicationId !== null || task.claim !== null) throw planningError('INVALID_STATE', `Task ${id} is not an unclaimed draft: only unclaimed draft tasks can be assigned to this plan`, field, 'tanduna.quests.create');
  }
}
export function draftSubmission(draft: TaskPublicationDraft): SubmitTaskPublicationInput {
  if (!draft.plan.optionKey || draftTaskIds(draft.plan).length === 0 || draft.plan.waves.some((wave) => wave.taskIds.length === 0)) invalid('The saved draft needs a poll option and tasks, and no empty wave, before it can be submitted. Fix it with tanduna.task_plans.save_draft, then submit with the revision that returns.', 'expectedDraftRevision', 'tanduna.task_plans.save_draft');
  return { proposalId: draft.proposalId, optionKey: draft.plan.optionKey, waves: structuredClone(draft.plan.waves),
    taskIds: draftTaskIds(draft.plan), dependencies: structuredClone(draft.plan.dependencies) };
}
