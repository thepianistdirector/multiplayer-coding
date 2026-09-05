import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionCallback } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function GET(request: Request) {
  return handleGitHubConnectionCallback(request, await getApp(), await readSessionToken(), saveApp);
}
