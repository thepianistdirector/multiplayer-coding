'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { preserveTaskScopeText, readTaskEditValues, validateTaskEditValues, type TaskEditState } from '../../../../../../lib/task-edit-form';

export async function updateTaskAction(_previous: TaskEditState, data: FormData): Promise<TaskEditState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(data.get('slug'));
  const taskId = String(data.get('taskId'));
  const values = readTaskEditValues(data);
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  const validated = validateTaskEditValues(values, task.fields);
  if (!validated.ok) return { status: 'invalid', values, errors: validated.errors };
  const updated = await app.updateTask(user.id, task.id, preserveTaskScopeText(task.fields, {
    ...task.fields,
    ...validated.fields,
  }), validated.expectedRevision).then(
    (saved) => ({ ok: true as const, saved }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!updated.ok) {
    if (isDomainError(updated.error) && updated.error.code === 'CONFLICT') {
      return { status: 'rejected', values, message: 'This task changed after you opened it. Your entries are kept. Compare with the saved task, then reload the editor before saving a new revision.' };
    }
    if (isDomainError(updated.error)) return { status: 'rejected', values, message: updated.error.message };
    throw updated.error;
  }
  await saveApp(app);
  revalidatePath(`/p/${project.slug}/tasks/${task.id}`);
  revalidatePath(`/projects/${project.slug}/tasks/${task.id}`);
  revalidatePath(`/p/${project.slug}/tasks`);
  revalidatePath(`/p/${project.slug}`);
  revalidatePath(`/projects/${project.slug}`);
  redirect(`/projects/${project.slug}/tasks/${updated.saved.id}`);
}
