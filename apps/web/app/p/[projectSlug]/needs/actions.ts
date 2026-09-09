'use server';
import { revalidatePath } from 'next/cache';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { runNeedAction, type NeedAttempt } from '../../../../lib/project-needs-form';

export async function projectNeedAction(attempt: NeedAttempt, checkOnly: boolean) {
  return runNeedAction(attempt, checkOnly, {
    actorId: async () => (await currentActor())?.id ?? null,
    app: getApp,
    origin: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
    revalidate: (slug) => {
      revalidatePath(`/p/${slug}/needs`);
      revalidatePath(`/projects/${slug}`);
      revalidatePath('/explore');
    },
  });
}
