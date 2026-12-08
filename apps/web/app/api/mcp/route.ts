import { loadConfig } from '@multiplayer/config';
import type { AppContract } from '@multiplayer/server';
import { createTandunaMcpHandlers } from '../../../lib/mcp-handler';
import { getApp, saveApp } from '../../../lib/app-instance';
import { resolveClerkBearerActor } from '../../../lib/clerk-mcp';
import { resolveSupabaseBearerActor } from '../../../lib/supabase-bearer-actor';

export const dynamic = 'force-dynamic';

const handlers = createTandunaMcpHandlers({
  getApp,
  saveApp,
  resolveActor: (request: Request, app: AppContract) =>
    loadConfig().authMode === 'clerk' ? resolveClerkBearerActor(request, app) : resolveSupabaseBearerActor(request, app),
});

export const { POST, GET, DELETE } = handlers;
