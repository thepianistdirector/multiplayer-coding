import { NextResponse } from 'next/server';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSignInRequest } from '../../../../../lib/sign-in';
import { loadConfig } from '@multiplayer/config';

export async function POST(request: Request) {
  // Under Clerk the only way in is the Clerk session exchange; no app password signs in.
  if (loadConfig().authMode === 'clerk') return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
  return handleSignInRequest(request, await getApp(), saveApp);
}
