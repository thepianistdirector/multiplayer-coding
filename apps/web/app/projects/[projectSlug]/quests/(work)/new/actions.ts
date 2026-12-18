'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_CLASSES, isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../../lib/not-found';
import { clearPublicReadCache } from '../../../../../../lib/public-read-cache';
import { readTaskCreateValues, validateTaskCreateValues, type TaskCreateState } from '../../../../../../lib/task-create-form';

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
  const sizeClass = GAUNTLET_SIZE_CLASSES.find((size) => size === values.sizeClass) ?? GAUNTLET_DEFAULT_SIZE_CLASS;
  const publish = formData.get('intent') === 'publish';
  const created = await loadOrNotFoundAsync(() => app.createTask(user.id, project.id, validation.fields, { sizeClass, publish })).then(
    (task) => ({ ok: true as const, task }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    // A refused publication (no connected repository) saves nothing; the form keeps what was typed.
    if (isDomainError(created.error) && (created.error.code === 'INVALID_INPUT' || created.error.details.reason === 'repository-missing')) {
      return { status: 'rejected', values, message: created.error.message };
    }
    throw created.error;
  }
  await saveApp(app);
  revalidatePath(`/projects/${project.slug}/quests`);
  revalidatePath(`/projects/${project.slug}`);
  if (publish) {
    clearPublicReadCache();
    revalidatePath('/quests');
  }
  redirect(`/projects/${project.slug}/quests/${created.task.id}${publish ? '?notice=published' : ''}`);
}
