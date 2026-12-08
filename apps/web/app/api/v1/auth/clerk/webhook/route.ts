import { loadConfig } from '@multiplayer/config';
import { NextResponse } from 'next/server';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { handleClerkWebhook } from '../../../../../../lib/clerk-auth';

export async function POST(request: Request) {
  if (loadConfig().authMode !== 'clerk') return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
  return handleClerkWebhook(request, await getApp(), saveApp);
}
