import { revalidatePath } from 'next/cache';
import { getApp } from '../../../../../../lib/app-instance';
import { handleListProjectMedia, handleUpdateProjectMedia } from '../../../../../../lib/project-media-handlers';
import { readSessionToken } from '../../../../../../lib/session';

type Context = { params: Promise<{ projectSlug: string }> };
export async function GET(_request: Request, context: Context) {
  const { projectSlug } = await context.params;
  return handleListProjectMedia(await getApp(), projectSlug, await readSessionToken());
}
export async function PUT(request: Request, context: Context) {
  const { projectSlug } = await context.params;
  const response = await handleUpdateProjectMedia(request, await getApp(), projectSlug, await readSessionToken());
  if (response.ok) {
    revalidatePath('/projects');
    revalidatePath('/');
    revalidatePath(`/projects/${encodeURIComponent(projectSlug)}`);
    revalidatePath(`/projects/${encodeURIComponent(projectSlug)}/settings`);
    revalidatePath(`/projects/${encodeURIComponent(projectSlug)}/settings/images`);
    revalidatePath(`/projects/${encodeURIComponent(projectSlug)}/settings/story`);
  }
  return response;
}
