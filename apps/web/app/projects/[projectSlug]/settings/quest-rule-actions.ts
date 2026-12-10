'use server';

import { revalidatePath } from 'next/cache';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';

export async function setQuestRuleAction(formData: FormData): Promise<void> {
  const user = await requireActor();
  const slug = String(formData.get('slug'));
  await (await getApp()).setQuestRule(user.id, slug, formData.get('require') === 'true');
  revalidatePath(`/projects/${slug}/settings`);
}
