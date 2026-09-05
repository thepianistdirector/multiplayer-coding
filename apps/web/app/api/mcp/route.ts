import { createTandunaMcpHandlers } from '../../../lib/mcp-handler';
import { getApp, saveApp } from '../../../lib/app-instance';
import { resolveSupabaseBearerActor } from '../../../lib/supabase-bearer-actor';

export const dynamic = 'force-dynamic';

const handlers = createTandunaMcpHandlers({
  getApp,
  saveApp,
  resolveActor: resolveSupabaseBearerActor,
});

export const { POST, GET, DELETE } = handlers;
