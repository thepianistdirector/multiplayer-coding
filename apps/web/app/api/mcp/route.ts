import { loadConfig } from '@multiplayer/config';
import type { AppContract } from '@multiplayer/server';
import { createTandunaMcpHandlers } from '../../../lib/mcp-handler';
import { getApp, saveApp } from '../../../lib/app-instance';
import { resolveClerkBearerActor } from '../../../lib/clerk-mcp';

export const dynamic = 'force-dynamic';

const handlers = createTandunaMcpHandlers({
  getApp,
  saveApp,
  // Local mode has no bearer sign-in.
  resolveActor: async (request: Request, app: AppContract) =>
    loadConfig().authMode === 'clerk' ? resolveClerkBearerActor(request, app) : null,
});

export const { POST, GET, DELETE } = handlers;
