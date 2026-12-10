'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import {
  TASK_EFFORT_LEVELS,
  type TaskModelOption,
  type TaskModelRequirement,
} from '@multiplayer/server';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { clearPublicReadCache } from '../../../../../lib/public-read-cache';
import type { TaskActionState } from '../../../../../lib/task-form';

function taskPath(slug: string, taskId: string): string {
  return `/p/${slug}/tasks/${taskId}`;
}

function refreshTask(slug: string, taskId: string): void {
  revalidatePath(taskPath(slug, taskId));
  revalidatePath(`/p/${slug}/tasks`);
  revalidatePath(`/p/${slug}`);
}

function isStaleError(error: unknown): boolean {
  return isDomainError(error) && (error.code === 'INVALID_STATE' || error.code === 'INVALID_INPUT');
}

export async function publishAction(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  try {
    await loadOrNotFound(() => app.publishQuest(user.id, taskId));
  } catch (error) {
    if (!isStaleError(error)) throw error;
    redirect(`${taskPath(slug, taskId)}?notice=changed`);
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  clearPublicReadCache();
  revalidatePath('/quests');
  redirect(`${taskPath(slug, taskId)}?notice=published`);
}

/** For work merged without a green check: closes the quest with the pull request that merged it. */
export async function markDoneAction(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  const pullNumber = Number(String(formData.get('pullNumber') ?? '').trim().replace(/^#/, ''));
  try {
    await loadOrNotFound(() => app.markQuestDone(user.id, taskId, pullNumber));
  } catch (error) {
    if (!isStaleError(error)) throw error;
    const badNumber = isDomainError(error) && error.code === 'INVALID_INPUT';
    redirect(`${taskPath(slug, taskId)}?notice=${badNumber ? 'done-number' : 'changed'}`);
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  revalidatePath(`/projects/${slug}/tasks/${taskId}`);
  clearPublicReadCache();
  revalidatePath('/quests');
  redirect(`${taskPath(slug, taskId)}?notice=done`);
}

export async function claimAction(
  _state: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  const rawNote = formData.get('note');
  const note = typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim().slice(0, 280) : null;
  try {
    await loadOrNotFound(() => app.claimTask(user.id, taskId, note));
  } catch (error) {
    if (isDomainError(error) && error.details.reason === 'claim-limit') return { status: 'error', message: error.message };
    if (isStaleError(error))
      return {
        status: 'error',
        message:
          'This task can no longer be claimed. Check its current status before trying again.',
      };
    throw error;
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  redirect(`${taskPath(slug, taskId)}?notice=claimed`);
}

export async function releaseAction(
  _state: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  try {
    await loadOrNotFound(() => app.releaseTaskClaim(user.id, taskId));
  } catch (error) {
    if (isStaleError(error))
      return {
        status: 'error',
        message: 'This claim changed. Check its current status before trying again.',
      };
    throw error;
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  redirect(`${taskPath(slug, taskId)}?notice=released`);
}

/**
 * Add, remove, save the note, or clear. Every intent is applied to the
 * requirement read for this request rather than rows carried by the form.
 * The expected requirement lets persistence reject a concurrent edit.
 * Invalid input keeps the saved requirement untouched.
 */
export async function modelRequirementAction(
  _state: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  const path = taskPath(slug, taskId);
  const removeRaw = formData.get('remove');
  const intent = removeRaw !== null ? 'remove' : String(formData.get('intent') ?? 'save');

  const { task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  const current = task.modelRequirement ?? null;
  const expectedRequirement = structuredClone(current);
  let allowed: TaskModelOption[] = current ? [...current.allowed] : [];

  if (intent === 'remove') {
    // A row is named by provider+model, not by position, so a stale form cannot drop the wrong one.
    let target: unknown;
    try {
      target = JSON.parse(String(removeRaw));
    } catch {
      return { status: 'error', message: 'Check the model and minimum effort, then try again.' };
    }
    if (!Array.isArray(target) || typeof target[0] !== 'string' || typeof target[1] !== 'string') {
      return { status: 'error', message: 'Check the model and minimum effort, then try again.' };
    }
    const [provider, model] = target as [string, string];
    allowed = allowed.filter((option) => !(option.provider === provider && option.model === model));
  } else if (intent === 'add') {
    const provider = String(formData.get('provider') ?? '').trim();
    const model = String(formData.get('model') ?? '').trim();
    const effort = String(formData.get('minEffort') ?? '');
    if (!provider || !model)
      return { status: 'error', message: 'Enter both a provider and a model.' };
    if (effort !== '' && !(TASK_EFFORT_LEVELS as readonly string[]).includes(effort)) {
      return { status: 'error', message: 'Check the model and minimum effort, then try again.' };
    }
    if (
      allowed.length >= 8 &&
      !allowed.some((option) => option.provider === provider && option.model === model)
    )
      return {
        status: 'error',
        message: 'Eight models is the limit. Remove one before adding another.',
      };
    const minEffort = effort === '' ? null : (effort as TaskModelOption['minEffort']);
    allowed = [
      ...allowed.filter((option) => !(option.provider === provider && option.model === model)),
      { provider, model, minEffort },
    ];
  }
  const rawNote = formData.get('modelNote');
  const originalNote = formData.get('originalModelNote');
  const unchangedNote =
    intent === 'add' && typeof originalNote === 'string' && originalNote === rawNote;
  const note =
    intent === 'remove' || unchangedNote
      ? (current?.note ?? null)
      : typeof rawNote === 'string' && rawNote.trim()
        ? rawNote.trim().slice(0, 280)
        : null;
  const replacesNote = intent === 'save' || (intent === 'add' && !unchangedNote);
  if (replacesNote && originalNote !== (current?.note ?? '')) {
    return {
      status: 'error',
      message: 'Model instructions changed after you opened this form. Your entries are kept. Check the saved task, then reload before saving a replacement note.',
    };
  }
  const requirement: TaskModelRequirement | null =
    intent === 'clear' || allowed.length === 0 ? null : { allowed, note };
  try {
    await loadOrNotFound(() =>
      app.setTaskModelRequirement(user.id, taskId, requirement, expectedRequirement),
    );
  } catch (error) {
    if (isDomainError(error) && error.code === 'CONFLICT')
      return {
        status: 'error',
        message: 'Model instructions changed. Check the saved task before retrying.',
      };
    if (isStaleError(error))
      return { status: 'error', message: 'Check the model and minimum effort, then try again.' };
    throw error;
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  redirect(`${path}?notice=${intent === 'clear' ? 'model-cleared' : 'model-saved'}`);
}
