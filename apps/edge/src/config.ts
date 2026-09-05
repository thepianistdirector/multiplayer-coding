import {
  MOCK_PLATFORM_PUBLIC_KEY_HEX,
  MOCK_PLATFORM_SEED_HEX,
  signPayload,
} from './crypto.ts';
import type { AuthEnv } from './auth.ts';

/** RFC 8032 Ed25519 test-vector seed shipped in wrangler.toml. Never valid in production. */
export const DEFAULT_WRANGLER_SIGNING_SEED = MOCK_PLATFORM_SEED_HEX;
export const DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY = MOCK_PLATFORM_PUBLIC_KEY_HEX;
const DEV_PLACEHOLDER_PLATFORM_TOKEN = 'dev-only-not-for-production';

export function isDefaultOrEmptySigningSeed(seed: string | undefined): boolean {
  return !seed || seed.toLowerCase() === DEFAULT_WRANGLER_SIGNING_SEED;
}

export function isDefaultOrEmptySigningPublicKey(publicKey: string | undefined): boolean {
  return !publicKey || publicKey.toLowerCase() === DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY;
}

function isEd25519KeyHex(value: string | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);
}

export function assertEdgeConfig(env: AuthEnv): void {
  if (env.MOCK_PLATFORM_SEED_HEX !== undefined && !isEd25519KeyHex(env.MOCK_PLATFORM_SEED_HEX)) {
    throw new Error('signing seed must be exactly 64 hexadecimal characters');
  }
  if (
    env.MOCK_PLATFORM_PUBLIC_KEY_HEX !== undefined &&
    !isEd25519KeyHex(env.MOCK_PLATFORM_PUBLIC_KEY_HEX)
  ) {
    throw new Error('signing public key must be exactly 64 hexadecimal characters');
  }
  if (env.ENVIRONMENT !== 'production') {
    return;
  }
  const token = env.PLATFORM_API_TOKEN;
  if (!token || token === DEV_PLACEHOLDER_PLATFORM_TOKEN) {
    throw new Error('PLATFORM_API_TOKEN is required in production');
  }
  if (isDefaultOrEmptySigningSeed(env.MOCK_PLATFORM_SEED_HEX)) {
    throw new Error('production signing seed must not use the wrangler.toml default');
  }
  if (isDefaultOrEmptySigningPublicKey(env.MOCK_PLATFORM_PUBLIC_KEY_HEX)) {
    throw new Error('production signing public key must not use the wrangler.toml default');
  }
}

export async function assertEdgeSigningReady(env: AuthEnv): Promise<void> {
  await signPayload(
    { protocolVersion: 1, purpose: 'edge-signing-readiness' },
    env.MOCK_PLATFORM_SEED_HEX ?? MOCK_PLATFORM_SEED_HEX,
    env.MOCK_PLATFORM_PUBLIC_KEY_HEX ?? MOCK_PLATFORM_PUBLIC_KEY_HEX,
  );
}

export function corsHeaders(request: Request, env: Pick<AuthEnv, 'ALLOWED_ORIGINS'>): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin) {
    return {};
  }
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (!allowed.includes(origin)) {
    return {};
  }
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization,content-type,x-runner-id,x-owner-id',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    vary: 'origin',
  };
}
