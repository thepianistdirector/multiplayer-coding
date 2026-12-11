'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { authReturnEntry } from '../../../../../lib/auth-return';
import { loadOrNotFound, throwNotFoundOnAuthError } from '../../../../../lib/not-found';
import { clearPublicReadCache } from '../../../../../lib/public-read-cache';
import type { TaskActionState } from '../../../../../lib/task-form';

/**
 * Claims a quest from its public page. A signed-out visitor is sent to sign in and back to
 * the quest. `join=1` is the "Join the project and claim" button. Claiming a public project's
 * quest joins it in the claim's own transaction, so a refused claim joins nobody; any other
 * project is joined first. The server decides everything else (role, publication, prerequisites, state).
 */
export async function publicClaimAction(_state: TaskActionState, formData: FormData): Promise<TaskActionState> {
  const slug = String(formData.get('slug') ?? '');
  const taskId = String(formData.get('taskId') ?? '');
  const questPath = `/projects/${slug}/quests/${taskId}`;
  const user = await currentActor();
  if (!user) redirect(authReturnEntry('/auth/sign-in', questPath));
  const app = await getApp();
  // The scoped read ties the task to this project, so a mismatched slug is an ordinary 404.
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  const joining = formData.get('join') === '1';
  const joinedFirst = joining && project.visibility !== 'PUBLIC';
  if (joinedFirst) await loadOrNotFound(() => app.joinCommunity(user.id, project.id));
  try {
    // Not through loadOrNotFound: a member whose role cannot claim gets FORBIDDEN, which it would turn into a 404.
    await app.claimTask(user.id, task.id, null);
  } catch (error) {
    if (!isDomainError(error) || !['INVALID_STATE', 'INVALID_INPUT', 'FORBIDDEN'].includes(error.code)) throwNotFoundOnAuthError(error);
    if (joinedFirst) {
      await saveApp(app);
      revalidatePath(`/projects/${project.slug}`);
    }
    if (isDomainError(error) && error.details.reason === 'claim-limit') return { status: 'error', message: error.message };
    const prefix = joinedFirst ? 'You joined the project, but this' : 'This';
    return {
      status: 'error',
      message:
        error.code === 'FORBIDDEN'
          ? 'Your role in this project cannot claim quests. Ask a maintainer.'
          : `${prefix} quest can no longer be claimed. Reload the page to see its current status.`,
    };
  }
  await saveApp(app);
  clearPublicReadCache();
  revalidatePath('/quests');
  revalidatePath(questPath);
  revalidatePath(`/projects/${project.slug}`);
  if (joining) revalidatePath(`/projects/${project.slug}`, 'layout');
  revalidatePath('/me');
  redirect(`${questPath}?claim=claimed`);
}

/**
 * Gives a quest back from its public page. Only the holder's own claim is released: when the
 * saved claim is no longer theirs (already released, perhaps claimed again by someone else),
 * the second press changes nothing and the page shows the quest's current state.
 */
export async function publicReleaseAction(_state: TaskActionState, formData: FormData): Promise<TaskActionState> {
  const slug = String(formData.get('slug') ?? '');
  const taskId = String(formData.get('taskId') ?? '');
  const questPath = `/projects/${slug}/quests/${taskId}`;
  const user = await currentActor();
  if (!user) redirect(authReturnEntry('/auth/sign-in', questPath));
  const app = await getApp();
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  let released: boolean;
  try {
    // The holder check and the release happen together on the server: a claim someone else
    // made in between is never released, and a second press is a no-op.
    released = await app.releaseOwnTaskClaim(user.id, task.id);
  } catch (error) {
    if (!isDomainError(error) || error.code !== 'INVALID_STATE') throwNotFoundOnAuthError(error);
    return {
      status: 'error',
      message: 'An agent run for this quest is still active. Stop it in the workspace, then release the quest.',
    };
  }
  if (released) {
    await saveApp(app);
    clearPublicReadCache();
    revalidatePath('/quests');
    revalidatePath(`/projects/${project.slug}`);
    revalidatePath('/me');
  }
  revalidatePath(questPath);
  redirect(`${questPath}?claim=released`);
}
