import { MOCK_PLATFORM_SEED_HEX } from './crypto.ts';
import type { AuthEnv } from './auth.ts';

/** RFC 8032 Ed25519 test-vector seed shipped in wrangler.toml. Never valid in production. */
export const DEFAULT_WRANGLER_SIGNING_SEED = MOCK_PLATFORM_SEED_HEX;
const DEV_PLACEHOLDER_PLATFORM_TOKEN = 'dev-only-not-for-production';

export function isDefaultOrEmptySigningSeed(seed: string | undefined): boolean {
  return !seed || seed === DEFAULT_WRANGLER_SIGNING_SEED;
}

export function assertEdgeConfig(env: AuthEnv): void {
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
