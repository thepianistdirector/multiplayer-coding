'use server';

import { revalidatePath } from 'next/cache';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { isFrameworkControlError } from '../../../../../../lib/conversation-form';
import {
  replacementPlanPage,
  submitTaskSupersession,
  supersessionTaskView,
  type SupersessionReadResult,
  type ReplacementPage,
  type SupersessionTaskView,
  type SupersessionResult,
} from '../../../../../../lib/task-supersession-form';

async function editor(slug: string, taskId: string) {
  const actor = await requireActor();
  const app = await getApp();
  const view = await app.getScopedTask(slug, taskId, actor.id);
  const allowed =
    view.project.visibility === 'PUBLIC' &&
    (await app.capabilitiesFor(actor.id, view.project)).has('task.create');
  return { actor, app, view, allowed };
}
export async function supersedeTaskAction(
  slug: string,
  taskId: string,
  _previous: SupersessionResult | null,
  data: FormData,
) {
  const actor = await requireActor();
  const app = await getApp();
  return submitTaskSupersession(taskId, data, {
    read: () => app.getScopedTask(slug, taskId, actor.id),
    allowed: async () =>
      (
        await app.capabilitiesFor(
          actor.id,
          (await app.getScopedTask(slug, taskId, actor.id)).project,
        )
      ).has('task.create'),
    update: (input) => app.supersedeLegacyTask(actor.id, slug, input),
    persist: () => saveApp(app),
    revalidate: () => {
      for (const path of [
        `/p/${slug}`,
        `/p/${slug}/tasks`,
        `/p/${slug}/tasks/${taskId}`,
        `/p/${slug}/tasks/${taskId}/supersede`,
        `/p/${slug}/tasks/${taskId}/edit`,
        `/p/${slug}/tasks/${taskId}/brief`,
        `/projects/${slug}`,
        `/projects/${slug}/tasks/${taskId}`,
      ])
        revalidatePath(path);
    },
  });
}
export async function listReplacementPlansAction(
  slug: string,
  taskId: string,
  cursor: string | null,
): Promise<SupersessionReadResult<ReplacementPage>> {
  try {
    const { app, actor, allowed } = await editor(slug, taskId);
    if (!allowed)
      return {
        ok: false,
        error: 'This replacement-plan picker requires task editing access in a public project.',
      };
    return {
      ok: true,
      value: replacementPlanPage(
        await app.listPublishedTaskPlans(slug, actor.id, {
          limit: 10,
          ...(cursor ? { cursor } : {}),
        }),
      ),
    };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    return {
      ok: false,
      error: 'Published plans could not be loaded. Your selection and reason are kept. Try again.',
    };
  }
}
export async function reloadSupersessionTaskAction(
  slug: string,
  taskId: string,
): Promise<SupersessionReadResult<SupersessionTaskView>> {
  try {
    const { app, actor, view, allowed } = await editor(slug, taskId);
    if (!allowed)
      return {
        ok: false,
        error: 'The saved task could not be reloaded with your current editing access.',
      };
    const { task: summary } = await app.getScopedTaskView(slug, taskId, actor.id);
    return { ok: true, value: supersessionTaskView(view.task, summary.publication) };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    return {
      ok: false,
      error: 'The saved task could not be loaded. Your selection and reason are kept. Try again.',
    };
  }
}
