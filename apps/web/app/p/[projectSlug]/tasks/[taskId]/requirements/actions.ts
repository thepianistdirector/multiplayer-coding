'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import {
  buildRequirements,
  readRequirementsValues,
  requirementsFieldFor,
  requirementsMessage,
  type RequirementsFormState,
} from '../../../../../../lib/task-requirements-form';

const CHANGED =
  'This quest changed after you opened the form. Your entries are kept. Reload to see the saved quest, then save again.';
const CLOSED =
  'Planning requirements can change only on an unclaimed draft quest with no runs. Create a new quest version to change them.';
const NOT_CONNECTED =
  "The quest's repository is no longer connected to this project. Set a connected one with tanduna.tasks.update (repositoryId) through MCP, then save again.";

/**
 * Saves a draft quest's planning requirements through the same server path as
 * `tanduna.tasks.set_requirements`. The server enforces the revision, the edit
 * boundary and the repository; this action only turns its answers into form text.
 */
export async function saveRequirementsAction(
  _previous: RequirementsFormState,
  data: FormData,
): Promise<RequirementsFormState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(data.get('slug'));
  const taskId = String(data.get('taskId'));
  const values = readRequirementsValues(data);
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  // Saved fields fill part of the plan, so they must be the ones the person saw.
  if (values.expectedRevision !== String(task.revision)) return { status: 'rejected', message: CHANGED };
  const built = buildRequirements(values, {
    fields: task.fields,
    modelRequirement: task.modelRequirement ?? null,
    planningRequirements: task.planningRequirements ?? null,
  });
  if (!built.ok) return { status: 'rejected', message: built.message, ...(built.field ? { field: built.field } : {}) };
  try {
    // The models the form showed must still be the saved ones when the server writes.
    await app.setTaskPlanningRequirements(user.id, task.id, built.requirements, built.expectedRevision, task.modelRequirement ?? null);
  } catch (error) {
    if (!isDomainError(error)) throw error;
    const argument = error.details.argument;
    if (error.code === 'CONFLICT') return { status: 'rejected', message: CHANGED };
    if (error.code === 'INVALID_STATE') return { status: 'rejected', message: CLOSED };
    if (error.code === 'FORBIDDEN')
      return { status: 'rejected', message: 'Only a project maintainer can set planning requirements.' };
    if (error.code === 'INVALID_INPUT' && argument === 'requirements.repository.connectionId')
      return { status: 'rejected', message: NOT_CONNECTED, field: 'baseBranch' };
    const field = requirementsFieldFor(argument);
    return { status: 'rejected', message: requirementsMessage(error.message), ...(field ? { field } : {}) };
  }
  await saveApp(app);
  const path = `/p/${project.slug}/tasks/${task.id}`;
  revalidatePath(path);
  revalidatePath(`/projects/${project.slug}/tasks/${task.id}`);
  redirect(`${path}?notice=requirements-saved`);
}
