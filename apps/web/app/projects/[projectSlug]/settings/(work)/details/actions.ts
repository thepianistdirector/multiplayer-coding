'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { saveProjectCategory, type ProjectCategoryState } from '../../../../../../lib/project-category-form';
import { saveProjectDetails, type ProjectDetailsState } from '../../../../../../lib/project-details-form';

const affected = (slug: string) => [`/projects/${slug}/settings`, `/projects/${slug}/settings/details`, `/projects/${slug}`, `/projects`, `/quests`, `/`];

/** Saves a project's name and tagline (#158) and returns to the page with the committed values. */
export async function saveProjectDetailsAction(_previous: ProjectDetailsState, data: FormData): Promise<ProjectDetailsState> {
  const actor = await requireActor();
  const app = await getApp();
  const slug = String(data.get('slug') ?? '');
  const state = await saveProjectDetails(data, {
    update: (input) => app.updateProjectIdentity(actor.id, slug, input),
    persist: () => saveApp(app),
    revalidate: () => {
      for (const path of affected(slug)) revalidatePath(path);
    },
  });
  if (state) return state;
  redirect(`/projects/${slug}/settings/details?notice=details-saved`);
}

/** Saves a project's category (#162) and returns to the page with the committed value. */
export async function saveProjectCategoryAction(_previous: ProjectCategoryState, data: FormData): Promise<ProjectCategoryState> {
  const actor = await requireActor();
  const app = await getApp();
  const slug = String(data.get('slug') ?? '');
  const state = await saveProjectCategory(data, {
    update: (input) => app.updateProjectCategory(actor.id, slug, input),
    persist: () => saveApp(app),
    revalidate: () => {
      for (const path of affected(slug)) revalidatePath(path);
    },
  });
  if (state) return state;
  redirect(`/projects/${slug}/settings/details?notice=category-saved`);
}
