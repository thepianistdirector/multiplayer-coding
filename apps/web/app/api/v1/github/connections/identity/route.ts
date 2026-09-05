import { getApp } from '../../../../../../lib/app-instance';
import { handleGitHubConnectionIdentity } from '../../../../../../lib/github-connection-handlers';
import { readSessionToken } from '../../../../../../lib/session';

export async function GET() {
  return handleGitHubConnectionIdentity(await getApp(), await readSessionToken());
}
