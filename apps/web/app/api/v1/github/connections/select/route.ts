import { revalidatePath } from 'next/cache';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionSelectWithResult } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function POST(request: Request) {
  const { response, projectSlug } = await handleGitHubConnectionSelectWithResult(
    request,
    await getApp(),
    await readSessionToken(),
    saveApp,
  );
  if (response.ok && projectSlug) {
    revalidatePath(`/p/${encodeURIComponent(projectSlug.trim())}`);
    revalidatePath(`/projects/${encodeURIComponent(projectSlug.trim())}`);
  }
  return response;
}
