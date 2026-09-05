import { getApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionCandidates } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function GET(request: Request) {
  return handleGitHubConnectionCandidates(request, await getApp(), await readSessionToken());
}
