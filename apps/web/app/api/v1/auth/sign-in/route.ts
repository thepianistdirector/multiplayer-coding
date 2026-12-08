import { NextResponse } from 'next/server';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSignInRequest } from '../../../../../lib/sign-in';
import { loadConfig } from '@multiplayer/config';
import { handleSupabasePasswordSignIn } from '../../../../../lib/supabase-auth-handlers';

export async function POST(request: Request) {
  const mode = loadConfig().authMode;
  // Under Clerk the only way in is the Clerk session exchange; no app password signs in.
  if (mode === 'clerk') return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
  const app = await getApp();
  return mode === 'supabase'
    ? handleSupabasePasswordSignIn(request, app, saveApp)
    : handleSignInRequest(request, app, saveApp);
}
