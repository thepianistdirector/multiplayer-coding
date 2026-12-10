'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_CLASSES, isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { clearPublicReadCache } from '../../../../../lib/public-read-cache';
import { readTaskCreateValues, validateTaskCreateValues, type TaskCreateState } from '../../../../../lib/task-create-form';

/** Saves a new quest and, unless the maintainer asked for a draft, publishes it. */
export async function createQuestAction(_previous: TaskCreateState, formData: FormData): Promise<TaskCreateState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const values = readTaskCreateValues(formData);
  const project = await loadOrNotFound(() => app.getPublicProject(slug, user.id));
  // New tasks target the project's connected repository, read here rather than from the form.
  const repository = await app.getProjectRepositoryConnection(project.slug, user.id);
  const validation = validateTaskCreateValues(values, repository?.id ?? null);
  if (!validation.ok) return { status: 'invalid', values, errors: validation.errors };
  const created = await loadOrNotFoundAsync(() => app.createTask(user.id, project.id, validation.fields)).then(
    (task) => ({ ok: true as const, task }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    if (isDomainError(created.error) && created.error.code === 'INVALID_INPUT') {
      return { status: 'rejected', values, message: created.error.message };
    }
    throw created.error;
  }
  // Saved before publishing, so a quest never reaches the board without its size.
  const sizeClass = GAUNTLET_SIZE_CLASSES.find((size) => size === values.sizeClass) ?? GAUNTLET_DEFAULT_SIZE_CLASS;
  await app.setQuestGauntletSettings(user.id, project.slug, created.task.id, { sizeClass, maxChangedLines: null, budgetReason: null });
  const publish = formData.get('intent') === 'publish';
  if (publish) await app.publishQuest(user.id, created.task.id);
  await saveApp(app);
  revalidatePath(`/p/${project.slug}/tasks`);
  revalidatePath(`/p/${project.slug}`);
  if (publish) {
    clearPublicReadCache();
    revalidatePath('/quests');
  }
  redirect(`/p/${project.slug}/tasks/${created.task.id}${publish ? '?notice=published' : ''}`);
}
