import { getApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionVerify } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function POST(request: Request) {
  return handleGitHubConnectionVerify(request, await getApp(), await readSessionToken());
}
