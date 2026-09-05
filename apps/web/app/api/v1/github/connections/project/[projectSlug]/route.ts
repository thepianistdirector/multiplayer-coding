import { getApp } from '../../../../../../../lib/app-instance';
import { handleProjectGitHubConnection } from '../../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../../lib/session';

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectSlug: string }> },
) {
  const { projectSlug } = await context.params;
  return handleProjectGitHubConnection(await getApp(), projectSlug, await readSessionToken());
}
