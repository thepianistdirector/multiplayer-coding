import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSignInRequest } from '../../../../../lib/sign-in';
import { loadConfig } from '@multiplayer/config';
import { handleSupabasePasswordSignIn } from '../../../../../lib/supabase-auth-handlers';

export async function POST(request: Request) {
  const app = await getApp();
  return loadConfig().authMode === 'supabase'
    ? handleSupabasePasswordSignIn(request, app, saveApp)
    : handleSignInRequest(request, app, saveApp);
}
