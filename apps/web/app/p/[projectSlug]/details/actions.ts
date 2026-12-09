'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { saveProjectDetails, type ProjectDetailsState } from '../../../../lib/project-details-form';

/** Saves a project's name and tagline (#158) and returns to the page with the committed values. */
export async function saveProjectDetailsAction(_previous: ProjectDetailsState, data: FormData): Promise<ProjectDetailsState> {
  const actor = await requireActor();
  const app = await getApp();
  const slug = String(data.get('slug') ?? '');
  const state = await saveProjectDetails(data, {
    update: (input) => app.updateProjectIdentity(actor.id, slug, input),
    persist: () => saveApp(app),
    revalidate: () => {
      for (const path of [`/p/${slug}`, `/p/${slug}/details`, `/projects/${slug}`, `/explore`, `/quests`, `/`]) revalidatePath(path);
    },
  });
  if (state) return state;
  redirect(`/p/${slug}/details?notice=details-saved`);
}
