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
  const path = `/projects/${slug}/tasks/${taskId}`;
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
