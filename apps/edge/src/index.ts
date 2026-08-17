import { authorizeWebSocket } from './auth.ts';
import { errorResponse, handleApi, json } from './api.ts';
import { assertEdgeConfig, corsHeaders } from './config.ts';
import type { RunState } from './events.ts';
import { MemoryStore } from './memory.ts';
import type { Env, LeaseRecord, PairingRecord, RunnerRecord } from './types.ts';

/**
 * PairingHub is the single control-plane store for pairings, runners, and leases.
 * RunnerGateway does not keep a second copy — it forwards here so indexes cannot diverge.
 * On wake, pairingsByHash is rebuilt by replaying persisted pairings through store.put().
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env);
    try {
      assertEdgeConfig(env);
    } catch {
      return json({ error: 'unavailable', code: 'UNAVAILABLE' }, 503, cors);
    }

    const url = new URL(request.url);
    if (request.headers.get('upgrade') === 'websocket') {
      return routeWebSocket(request, env, url);
    }
    if (
      url.pathname.startsWith('/v1/pair') ||
      url.pathname.startsWith('/v1/runners') ||
      url.pathname.startsWith('/v1/leases') ||
      url.pathname.startsWith('/v1/runs')
    ) {
      const id = env.PAIRING_HUB.idFromName('global');
      return env.PAIRING_HUB.get(id).fetch(request);
    }
    if (url.pathname === '/health') {
      return json({ ok: true, service: 'multiplayer-edge' }, 200, cors);
    }
    if (!request.headers.get('authorization')?.startsWith('Bearer ')) {
      return json({ error: 'unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    return json({ error: 'not found', code: 'NOT_FOUND' }, 404, cors);
  },
};

async function routeWebSocket(request: Request, env: Env, url: URL): Promise<Response> {
  const cors = corsHeaders(request, env);
  const runnerId = url.searchParams.get('runnerId');
  const runId = url.searchParams.get('runId');
  if (!runnerId && !runId) {
    if (!request.headers.get('authorization')?.startsWith('Bearer ')) {
      return json({ error: 'unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
    }
    return json({ error: 'runnerId or runId required', code: 'INVALID_INPUT' }, 400, cors);
  }
  // Auth + runner/lease identity live on PairingHub (single store).
  return env.PAIRING_HUB.get(env.PAIRING_HUB.idFromName('global')).fetch(request);
}

export class PairingHub {
  private readonly store = new MemoryStore();
  private readonly runs = new Map<string, RunState>();

  constructor(
    private readonly ctx: DurableObjectState,
    private readonly env: Env,
  ) {
    assertEdgeConfig(env);
    this.ctx.blockConcurrencyWhile(async () => {
      await hydrateControlPlaneStore(this.ctx.storage, this.store);
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade') === 'websocket') {
      try {
        await authorizeWebSocket(request, this.env, this.store);
      } catch (err) {
        return errorResponse(err, corsHeaders(request, this.env));
      }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    const response = await handleApi(request, {
      store: this.store,
      runs: this.runs,
      env: this.env,
    });
    await persistControlPlaneStore(this.ctx.storage, this.store);
    return response;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      return;
    }
    try {
      const parsed = JSON.parse(message) as { type?: string };
      if (parsed.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', serverTime: new Date().toISOString() }));
        return;
      }
    } catch {
      ws.send(JSON.stringify({ type: 'error', error: 'invalid message' }));
      return;
    }
    for (const client of this.ctx.getWebSockets()) {
      if (client !== ws) {
        client.send(message);
      }
    }
  }
}

export class RunnerGateway {
  constructor(
    _ctx: DurableObjectState,
    private readonly env: Env,
  ) {
    assertEdgeConfig(env);
  }

  async fetch(request: Request): Promise<Response> {
    // No local runner/lease store. Forward to PairingHub so state cannot split.
    return this.env.PAIRING_HUB.get(this.env.PAIRING_HUB.idFromName('global')).fetch(request);
  }
}

export class RunRoom {
  constructor(
    private readonly ctx: DurableObjectState,
    private readonly env: Env,
  ) {
    assertEdgeConfig(env);
  }

  async fetch(request: Request): Promise<Response> {
    // HTTP /v1/runs is owned by PairingHub. RunRoom only accepts already-authorized upgrades
    // if a client hits this binding directly — still fail-closed without a valid bearer.
    if (request.headers.get('upgrade') === 'websocket') {
      try {
        await authorizeWebSocket(request, this.env, new MemoryStore());
      } catch (err) {
        return errorResponse(err, corsHeaders(request, this.env));
      }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return handleApi(request, {
      store: new MemoryStore(),
      runs: new Map(),
      env: this.env,
    });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      return;
    }
    for (const client of this.ctx.getWebSockets()) {
      if (client !== ws) {
        client.send(message);
      }
    }
  }
}

async function hydrateControlPlaneStore(storage: DurableObjectStorage, store: MemoryStore): Promise<void> {
  const pairings = (await storage.get<PairingRecord[]>('pairings')) ?? [];
  const runners = (await storage.get<RunnerRecord[]>('runners')) ?? [];
  const leases = (await storage.get<LeaseRecord[]>('leases')) ?? [];
  for (const record of pairings) {
    store.put(record);
  }
  for (const runner of runners) {
    store.putRunner(runner);
  }
  for (const lease of leases) {
    store.putLease(lease);
  }
}

async function persistControlPlaneStore(storage: DurableObjectStorage, store: MemoryStore): Promise<void> {
  await storage.put('pairings', [...store.pairings.values()]);
  await storage.put('runners', [...store.runners.values()]);
  await storage.put('leases', [...store.leases.values()]);
}
