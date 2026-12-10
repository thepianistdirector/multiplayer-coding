'use server';

import { revalidatePath } from 'next/cache';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { saveProjectStory, type ProjectStoryState } from '../../../../../../lib/project-story-form';

export async function updateStoryAction(
  _previous: ProjectStoryState,
  data: FormData,
): Promise<ProjectStoryState> {
  const actor = await requireActor();
  const app = await getApp();
  return saveProjectStory(data, {
    read: (slug) => app.getProjectCampaignContent(slug, actor.id),
    configure: async (view) =>
      (await app.capabilitiesFor(actor.id, view.project)).has('project.configure'),
    update: (slug, input) => app.updateProjectCampaignContent(actor.id, slug, input),
    persist: () => saveApp(app),
    revalidate: (slug) => {
      revalidatePath(`/projects/${slug}/settings/story`);
      revalidatePath(`/projects/${slug}/settings`);
      revalidatePath(`/projects/${slug}`);
      revalidatePath('/projects');
      revalidatePath('/');
    },
  });
}
