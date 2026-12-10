import { revalidatePath } from 'next/cache';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionSelect } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function POST(request: Request) {
  const input = request.clone();
  const response = await handleGitHubConnectionSelect(request, await getApp(), await readSessionToken(), saveApp);
  if (response.ok) {
    const { projectSlug } = await input.json() as { projectSlug: string };
    revalidatePath(`/projects/${encodeURIComponent(projectSlug.trim())}/settings`);
    revalidatePath(`/projects/${encodeURIComponent(projectSlug.trim())}`);
  }
  return response;
}
