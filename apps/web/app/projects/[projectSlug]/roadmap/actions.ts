'use server';

import { revalidatePath } from 'next/cache';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { confirmProgressBaseline, type ProgressBaselineState } from '../../../../lib/project-progress-baseline';

export async function confirmOriginalPlan(projectSlug: string, previous: ProgressBaselineState, formData: FormData): Promise<ProgressBaselineState> {
  return confirmProgressBaseline(projectSlug, previous, formData, {
    actorId: async () => (await requireActor()).id,
    app: getApp,
    persist: saveApp,
    revalidate: slug => {
      revalidatePath(`/projects/${slug}`);
      revalidatePath(`/projects/${slug}/roadmap`);
      revalidatePath(`/p/${slug}`);
      revalidatePath('/');
      revalidatePath('/explore');
    },
  });
}
