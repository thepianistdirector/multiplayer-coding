import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSignInRequest } from '../../../../../lib/sign-in';

export async function POST(request: Request) {
  return handleSignInRequest(request, await getApp(), saveApp);
}
