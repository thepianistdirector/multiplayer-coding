import {
  AuthError,
  authorizeRun,
  authorizeRunnerRun,
  requireAuth,
  requireRunner,
} from './auth.ts';
import { assertEdgeConfig, assertEdgeSigningReady, corsHeaders } from './config.ts';
import { hashRunnerToken } from './crypto.ts';
import { ingestEvents, EventError, type RunState } from './events.ts';
import {
  claimLease,
  isRunnerEligibleForNewWork,
  issueLease,
  LeaseError,
  pendingLeasesForRunner,
} from './leases.ts';
import { MemoryStore } from './memory.ts';
import { hasActiveClaimedLeaseForRunner, runIdsBoundToRunner } from './run-access.ts';
import {
  completePairing,
  pairingStatus,
  startPairing,
  PairingError,
} from './pairing.ts';
import type { AuthEnv } from './auth.ts';
import type { EventEnvelope, ExecutionManifest, RunnerKind, RunnerStatus } from './types.ts';

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...extra },
  });
}

export function errorResponse(err: unknown, cors: Record<string, string> = {}): Response {
  if (err instanceof AuthError) {
    return json({ error: err.message, code: err.code }, err.status, cors);
  }
  if (err instanceof PairingError || err instanceof LeaseError || err instanceof EventError) {
    return json({ error: err.message, code: err.code }, err.status, cors);
  }
  return json({ error: 'internal error', code: 'INTERNAL' }, 500, cors);
}

export interface ApiContext {
  store: MemoryStore;
  runs: Map<string, RunState>;
  env: AuthEnv;
}

export async function handleApi(request: Request, ctx: ApiContext): Promise<Response> {
  const cors = corsHeaders(request, ctx.env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    assertEdgeConfig(ctx.env);
  } catch {
    return json({ error: 'unavailable', code: 'UNAVAILABLE' }, 503, cors);
  }

  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/health') {
    try {
      await assertEdgeSigningReady(ctx.env);
    } catch {
      return json({ error: 'unavailable', code: 'UNAVAILABLE' }, 503, cors);
    }
    return json({ ok: true, service: 'multiplayer-edge' }, 200, cors);
  }

  try {
    if (request.method === 'POST' && url.pathname === '/v1/pair/start') {
      const auth = await requireAuth(request, ctx.env, 'platform');
      const body = (await request.json()) as { ownerId?: string; kind?: RunnerKind };
      void body.ownerId;
      const result = await startPairing(ctx.store, {
        ownerId: auth.ownerId,
        kind: body.kind ?? 'PERSONAL',
        clientKey: clientKey(request),
      });
      return json(result, 201, cors);
    }
    if (request.method === 'POST' && url.pathname === '/v1/pair/complete') {
      const body = (await readJsonAfterAuth(request)) as {
        code?: string;
        publicKeyHex?: string;
        device?: { os: string; arch: string; runnerVersion: string };
      };
      await requireAuth(request, ctx.env, 'pairing', { pairingCode: body.code ?? '' });
      const completed = await completePairing(ctx.store, {
        code: body.code ?? '',
        publicKeyHex: body.publicKeyHex ?? '',
        device: body.device ?? { os: 'unknown', arch: 'unknown', runnerVersion: '0.0.0' },
        clientKey: clientKey(request),
      });
      ctx.store.putRunner({
        ...completed.credential,
        tokenHash: await hashRunnerToken(completed.runnerToken),
      });
      return json(
        {
          runnerId: completed.runnerId,
          runnerToken: completed.runnerToken,
          credential: completed.credential,
        },
        200,
        cors,
      );
    }
    const pairMatch = url.pathname.match(/^\/v1\/pair\/([^/]+)$/);
    if (request.method === 'GET' && pairMatch?.[1]) {
      await requireAuth(request, ctx.env, 'platform');
      const record = pairingStatus(ctx.store, pairMatch[1]);
      return json(
        {
          pairingId: record.pairingId,
          status: record.status,
          runnerId: record.runnerId,
          expiresAt: record.expiresAt,
        },
        200,
        cors,
      );
    }
    const heartbeat = url.pathname.match(/^\/v1\/runners\/([^/]+)\/heartbeat$/);
    if (request.method === 'POST' && heartbeat?.[1]) {
      const runner = await requireRunner(request, ctx.env, ctx.store, heartbeat[1]);
      const body = (await safeJson(request)) as { status?: RunnerStatus } | null;
      if (body?.status) {
        if (!isRunnerTelemetryStatus(body.status)) {
          throw new AuthError('invalid runner status', 400, 'INVALID_INPUT');
        }
        if (
          !runner.paused &&
          canHeartbeatUpdateStatus(ctx.store, runner.runnerId, runner.status)
        ) {
          runner.status = body.status;
        }
      }
      runner.lastSeenAt = new Date().toISOString();
      ctx.store.putRunner(runner);
      const pending = (
        isRunnerEligibleForNewWork(runner)
          ? pendingLeasesForRunner(ctx.store, runner.runnerId)
          : []
      )
        .map((lease) => {
          const token = ctx.store.leaseTokens.get(lease.leaseId);
          const summary: Record<string, unknown> = {
            leaseId: lease.leaseId,
            runId: lease.runId,
            pledgeId: lease.pledgeId,
            manifestDigest: lease.manifestDigest,
            claimBy: lease.claimBy,
            expiresAt: lease.expiresAt,
            signedManifest: lease.signedManifest,
          };
          if (token) {
            summary.token = token;
          }
          return summary;
        });
      const boundRunIds = runIdsBoundToRunner(ctx.store, runner.runnerId);
      const cancelRequests = [...ctx.store.runCancels.entries()]
        .filter(([runId, flag]) => flag && boundRunIds.has(runId))
        .map(([runId]) => runId);
      return json(
        { ok: true, serverTime: new Date().toISOString(), pendingLeases: pending, cancelRequests },
        200,
        cors,
      );
    }
    const runnerGet = url.pathname.match(/^\/v1\/runners\/([^/]+)$/);
    if (request.method === 'GET' && runnerGet?.[1]) {
      const auth = await requireAuth(request, ctx.env, 'viewer', { store: ctx.store });
      const runner = ctx.store.getRunner(runnerGet[1]);
      if (!runner) {
        return json({ error: 'not found', code: 'NOT_FOUND' }, auth.kind === 'platform' ? 404 : 401, cors);
      }
      if (auth.kind === 'runner' && auth.runnerId !== runner.runnerId) {
        return json({ error: 'unauthorized', code: 'UNAUTHORIZED' }, 401, cors);
      }
      return json(
        {
          runnerId: runner.runnerId,
          status: runner.status,
          lastSeenAt: runner.lastSeenAt,
          kind: runner.kind,
          publicKeyHex: runner.publicKeyHex,
        },
        200,
        cors,
      );
    }
    if (request.method === 'POST' && url.pathname === '/v1/leases') {
      await requireAuth(request, ctx.env, 'platform');
      const body = (await request.json()) as {
        runnerId: string;
        pledgeId: string;
        runId: string;
        manifest: ExecutionManifest;
      };
      const seedHex = ctx.env.MOCK_PLATFORM_SEED_HEX;
      const publicKeyHex = ctx.env.MOCK_PLATFORM_PUBLIC_KEY_HEX;
      const issued = await issueLease(ctx.store, {
        runnerId: body.runnerId,
        pledgeId: body.pledgeId,
        runId: body.runId,
        manifest: body.manifest,
        ...(seedHex ? { seedHex } : {}),
        ...(publicKeyHex ? { publicKeyHex } : {}),
      });
      ctx.store.leaseTokens.set(issued.lease.leaseId, issued.token);
      return json(
        {
          leaseId: issued.lease.leaseId,
          runnerId: issued.lease.runnerId,
          pledgeId: issued.lease.pledgeId,
          runId: issued.lease.runId,
          manifestDigest: issued.lease.manifestDigest,
          claimBy: issued.lease.claimBy,
          expiresAt: issued.lease.expiresAt,
          token: issued.token,
          signedManifest: issued.signedManifest,
        },
        201,
        cors,
      );
    }
    const claim = url.pathname.match(/^\/v1\/leases\/([^/]+)\/claim$/);
    if (request.method === 'POST' && claim?.[1]) {
      const auth = await requireAuth(request, ctx.env, 'runner', { store: ctx.store });
      const runnerId = auth.runnerId;
      if (!runnerId) {
        throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
      }
      const body = (await request.json()) as {
        runnerId?: string;
        token: string;
        manifestDigest: string;
      };
      const result = await claimLease(ctx.store, {
        leaseId: claim[1],
        runnerId,
        token: body.token,
        manifestDigest: body.manifestDigest,
      });
      ctx.store.leaseTokens.delete(claim[1]);
      return json(result, 200, cors);
    }
    const eventsMatch = url.pathname.match(/^\/v1\/runs\/([^/]+)\/events$/);
    if (eventsMatch?.[1] && request.method === 'POST') {
      const { binding } = await authorizeRunnerRun(request, ctx.env, ctx.store, eventsMatch[1]);
      const body = (await request.json()) as {
        runnerId?: string;
        projectId?: string;
        events: EventEnvelope[];
      };
      const existing = ctx.runs.get(binding.runId);
      if (
        existing &&
        (existing.runnerId !== binding.runnerId || existing.projectId !== binding.projectId)
      ) {
        throw new AuthError('not found', 404, 'NOT_FOUND');
      }
      const state = existing ?? {
        runId: binding.runId,
        runnerId: binding.runnerId,
        projectId: binding.projectId,
        cancelRequested: ctx.store.runCancels.get(binding.runId) === true,
        lastSequence: 0,
        events: [],
      };
      const result = ingestEvents(state, body.events);
      ctx.runs.set(binding.runId, state);
      return json(result, 200, cors);
    }
    if (eventsMatch?.[1] && request.method === 'GET') {
      const { binding } = await authorizeRun(request, ctx.env, ctx.store, eventsMatch[1]);
      const state = ctx.runs.get(binding.runId);
      return json(
        { events: state?.events ?? [], cancelRequested: state?.cancelRequested === true },
        200,
        cors,
      );
    }
    const cancelMatch = url.pathname.match(/^\/v1\/runs\/([^/]+)\/cancel$/);
    if (request.method === 'POST' && cancelMatch?.[1]) {
      await requireAuth(request, ctx.env, 'platform');
      const { binding } = await authorizeRun(request, ctx.env, ctx.store, cancelMatch[1]);
      ctx.store.runCancels.set(binding.runId, true);
      const state = ctx.runs.get(binding.runId);
      if (state) {
        state.cancelRequested = true;
        ctx.runs.set(binding.runId, state);
      }
      return json({ ok: true, runId: binding.runId, cancelRequested: true }, 200, cors);
    }

    readBearerOrUnauthorized(request);
    return json({ error: 'not found', code: 'NOT_FOUND' }, 404, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}

function readBearerOrUnauthorized(request: Request): void {
  const header = request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ') || !header.slice('Bearer '.length).trim()) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
}

/**
 * Auth is header-first: a missing Authorization must 401 even if the body is unreadable.
 * Callers invoke requireAuth/requireRunner immediately after this helper.
 */
async function readJsonAfterAuth(request: Request): Promise<unknown> {
  readBearerOrUnauthorized(request);
  return request.json();
}

function clientKey(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? 'local';
}

async function safeJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text) {
    return null;
  }
  return JSON.parse(text) as unknown;
}

function isRunnerTelemetryStatus(status: RunnerStatus): boolean {
  return status === 'ONLINE' || status === 'DEGRADED' || status === 'OFFLINE';
}

function canHeartbeatUpdateStatus(
  store: MemoryStore,
  runnerId: string,
  status: RunnerStatus,
): boolean {
  if (status === 'ONLINE' || status === 'DEGRADED' || status === 'OFFLINE') {
    return true;
  }
  return status === 'BUSY' && !hasActiveClaimedLeaseForRunner(store, runnerId);
}
