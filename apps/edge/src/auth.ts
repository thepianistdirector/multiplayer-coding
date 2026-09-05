import { hashRunnerToken, normalizePairingCode } from './crypto.ts';
import type { MemoryStore } from './memory.ts';
import { resolveRunBinding, type RunBinding } from './run-access.ts';
import type { RunnerRecord } from './types.ts';

export type AuthScope = 'platform' | 'runner' | 'viewer' | 'pairing';

export interface AuthEnv {
  PLATFORM_API_TOKEN?: string;
  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
  MOCK_PLATFORM_SEED_HEX?: string;
  MOCK_PLATFORM_PUBLIC_KEY_HEX?: string;
}

export interface AuthPrincipal {
  kind: 'platform' | 'runner' | 'pairing';
  ownerId: string;
  runnerId?: string;
}

export interface WebSocketAuthorization extends AuthPrincipal {
  channel:
    | { kind: 'runner'; runnerId: string }
    | { kind: 'run'; runId: string; runnerId: string; projectId: string };
}

export interface AuthOptions {
  store?: MemoryStore;
  runnerId?: string;
  pairingCode?: string;
  allowPaused?: boolean;
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

const DEV_PLACEHOLDER_PLATFORM_TOKEN = 'dev-only-not-for-production';

export function readBearer(request: Request): string {
  const header = request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  return token;
}

export function timingSafeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const max = Math.max(a.length, b.length);
  let mismatch = a.length === b.length ? 0 : 1;
  for (let i = 0; i < max; i += 1) {
    mismatch |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return mismatch === 0;
}

export function platformTokenConfigured(env: AuthEnv): boolean {
  const token = env.PLATFORM_API_TOKEN;
  if (!token) {
    return false;
  }
  if (env.ENVIRONMENT === 'production' && token === DEV_PLACEHOLDER_PLATFORM_TOKEN) {
    return false;
  }
  return true;
}

function matchPlatformToken(token: string, env: AuthEnv): boolean {
  if (!platformTokenConfigured(env) || !env.PLATFORM_API_TOKEN) {
    return false;
  }
  return timingSafeEqual(token, env.PLATFORM_API_TOKEN);
}

function ownerFromAuthenticatedPlatform(request: Request): string {
  const ownerId = request.headers.get('x-owner-id')?.trim();
  return ownerId && ownerId.length > 0 ? ownerId : 'platform';
}

/**
 * Deny-by-default authentication. Every /v1 endpoint must call this first.
 * Missing or invalid Authorization always yields 401 without internal detail.
 */
export async function requireAuth(
  request: Request,
  env: AuthEnv,
  scope: AuthScope,
  options: AuthOptions = {},
): Promise<AuthPrincipal> {
  const token = readBearer(request);

  if (scope === 'pairing') {
    const expected = options.pairingCode ?? '';
    if (!expected || !timingSafeEqual(normalizePairingCode(token), normalizePairingCode(expected))) {
      throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
    }
    return { kind: 'pairing', ownerId: 'pairing' };
  }

  if (matchPlatformToken(token, env)) {
    if (scope === 'runner') {
      throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
    }
    return { kind: 'platform', ownerId: ownerFromAuthenticatedPlatform(request) };
  }

  if (scope === 'platform') {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }

  const store = options.store;
  if (!store) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  const runner = store.findRunnerByTokenHash(await hashRunnerToken(token));
  if (!runner) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  if (runner.status === 'REVOKED' || (runner.paused && !options.allowPaused)) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  if (options.runnerId && runner.runnerId !== options.runnerId) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  return { kind: 'runner', ownerId: runner.ownerId, runnerId: runner.runnerId };
}

export async function requireRunner(
  request: Request,
  env: AuthEnv,
  store: MemoryStore,
  runnerId: string,
): Promise<RunnerRecord> {
  const auth = await requireAuth(request, env, 'runner', { store, runnerId, allowPaused: true });
  const runner = store.getRunner(auth.runnerId ?? runnerId);
  if (!runner) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  return runner;
}

export async function authorizeRun(
  request: Request,
  env: AuthEnv,
  store: MemoryStore,
  runId: string,
): Promise<{ principal: AuthPrincipal; binding: RunBinding }> {
  const principal = await requireAuth(request, env, 'viewer', { store });
  const binding = resolveRunBinding(store, runId);
  if (!binding) {
    throw new AuthError('not found', 404, 'NOT_FOUND');
  }
  if (principal.kind === 'runner' && principal.runnerId !== binding.runnerId) {
    throw new AuthError('not found', 404, 'NOT_FOUND');
  }
  return { principal, binding };
}

export async function authorizeRunnerRun(
  request: Request,
  env: AuthEnv,
  store: MemoryStore,
  runId: string,
): Promise<{ principal: AuthPrincipal; binding: RunBinding }> {
  const authorization = await authorizeRun(request, env, store, runId);
  if (authorization.principal.kind !== 'runner') {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  return authorization;
}

export async function authorizeWebSocket(
  request: Request,
  env: AuthEnv,
  store: MemoryStore,
): Promise<WebSocketAuthorization> {
  const url = new URL(request.url);
  const runnerId = url.searchParams.get('runnerId');
  const runId = url.searchParams.get('runId');
  if (runnerId && runId) {
    throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
  }
  if (runnerId) {
    const principal = await requireAuth(request, env, 'runner', { store, runnerId });
    return { ...principal, channel: { kind: 'runner', runnerId } };
  }
  if (runId) {
    const { principal, binding } = await authorizeRun(request, env, store, runId);
    return {
      ...principal,
      channel: {
        kind: 'run',
        runId: binding.runId,
        runnerId: binding.runnerId,
        projectId: binding.projectId,
      },
    };
  }
  throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
}
