import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionStart } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function POST(request: Request) {
  return handleGitHubConnectionStart(request, await getApp(), await readSessionToken(), saveApp);
}
