import { getApp, saveApp } from '../../../../../lib/app-instance';
import { readSessionToken } from '../../../../../lib/session';
import { handleSignOutRequest } from '../../../../../lib/sign-out';

export async function POST(request: Request) {
  return handleSignOutRequest(request, await getApp(), saveApp, await readSessionToken());
}
