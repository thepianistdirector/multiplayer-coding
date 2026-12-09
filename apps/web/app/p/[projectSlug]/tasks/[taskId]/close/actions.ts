'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { readCloseInput, type CloseQuestState } from '../../../../../../lib/task-close-form';

/** Closes an open quest through the same server path as `tanduna.tasks.close`. */
export async function closeQuestAction(_previous: CloseQuestState, data: FormData): Promise<CloseQuestState> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(data.get('slug'));
  const taskId = String(data.get('taskId'));
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  const read = readCloseInput(task.id, data);
  if (!read.ok) return { status: 'rejected', message: read.message };
  try {
    await app.closeQuest(user.id, project.slug, read.input);
  } catch (error) {
    if (!isDomainError(error)) throw error;
    const message =
      error.code === 'CONFLICT'
        ? 'This quest changed after you opened this page. Your reason is kept. Reload to see the saved quest, then close it again.'
        : error.code === 'INVALID_STATE'
          ? 'This quest was claimed or has pledge, run or build-slot history, so it stays open.'
          : error.code === 'FORBIDDEN'
            ? 'Only a project maintainer can close a quest.'
            : error.message;
    return { status: 'rejected', message };
  }
  await saveApp(app);
  for (const path of [
    `/p/${project.slug}`,
    `/p/${project.slug}/tasks`,
    `/p/${project.slug}/tasks/${task.id}`,
    `/projects/${project.slug}`,
    `/projects/${project.slug}/tasks/${task.id}`,
  ])
    revalidatePath(path);
  redirect(`/p/${project.slug}/tasks/${task.id}?notice=quest-closed`);
}
