import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleUsernameClaim } from '../../../../../lib/auth-http';

export async function POST(request: Request) {
  return handleUsernameClaim(request, await getApp(), saveApp);
}
