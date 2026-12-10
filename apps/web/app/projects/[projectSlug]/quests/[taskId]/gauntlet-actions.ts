'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError, type GauntletSettings } from '@multiplayer/domain';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const TASK = /^tsk_[a-z0-9]{6,64}$/;

/** Maintainer form on the quest page: size class plus an optional line budget and its reason, or reset to the default. */
export async function saveGauntletRulesAction(formData: FormData): Promise<void> {
  const user = await requireActor();
  const slug = String(formData.get('slug') ?? '');
  const taskId = String(formData.get('taskId') ?? '');
  if (!SLUG.test(slug) || !TASK.test(taskId)) redirect('/quests');
  const path = `/projects/${slug}/quests/${taskId}`;
  const reset = formData.get('intent') === 'reset';
  const rawBudget = String(formData.get('maxChangedLines') ?? '').trim();
  const budget = rawBudget === '' ? null : Number(rawBudget);
  const settings: GauntletSettings | null = reset
    ? null
    : {
        sizeClass: String(formData.get('sizeClass') ?? '') as GauntletSettings['sizeClass'],
        maxChangedLines: budget,
        budgetReason: String(formData.get('budgetReason') ?? '').trim() || null,
      };
  const app = await getApp();
  let outcome: 'saved' | 'reset' | 'invalid' | 'forbidden' = reset ? 'reset' : 'saved';
  try {
    await loadOrNotFound(() => app.setQuestGauntletSettings(user.id, slug, taskId, settings));
  } catch (error) {
    if (!isDomainError(error) || (error.code !== 'INVALID_INPUT' && error.code !== 'FORBIDDEN' && error.code !== 'INVALID_STATE')) throw error;
    outcome = error.code === 'FORBIDDEN' ? 'forbidden' : 'invalid';
  }
  if (outcome === 'saved' || outcome === 'reset') {
    await saveApp(app);
    revalidatePath(path);
  }
  redirect(`${path}?gauntlet=${outcome}#gauntlet-title`);
}

/** Maintainer control on each open pull request: judge its latest head again without a new push. */
export async function rerunGauntletAction(formData: FormData): Promise<void> {
  const user = await requireActor();
  const slug = String(formData.get('slug') ?? '');
  const taskId = String(formData.get('taskId') ?? '');
  const pullNumber = Number(formData.get('pullNumber'));
  if (!SLUG.test(slug) || !TASK.test(taskId) || !Number.isSafeInteger(pullNumber) || pullNumber < 1) redirect('/quests');
  const path = `/projects/${slug}/quests/${taskId}`;
  const app = await getApp();
  let outcome: 'rerun' | 'rerun-wait' | 'rerun-closed' | 'rerun-forbidden' | 'rerun-unavailable' = 'rerun';
  try {
    await loadOrNotFound(() => app.rerunQuestGauntlet(user.id, slug, taskId, pullNumber));
  } catch (error) {
    if (!isDomainError(error)) throw error;
    if (error.code === 'FORBIDDEN') outcome = 'rerun-forbidden';
    else if (error.code === 'INVALID_STATE' && typeof error.details.retryAfterMs === 'number') outcome = 'rerun-wait';
    else if (error.code === 'INVALID_STATE' && error.details.reason === 'gate-unavailable') outcome = 'rerun-unavailable';
    else if (error.code === 'INVALID_STATE') outcome = 'rerun-closed';
    else throw error;
  }
  if (outcome === 'rerun') await saveApp(app);
  revalidatePath(path);
  redirect(`${path}?gauntlet=${outcome}#gauntlet-title`);
}
