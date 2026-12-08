import { trustedProxy } from './origin';

export interface RateLimitWindow {
  count: number;
  resetAt: number;
}

const windows = new Map<string, RateLimitWindow>();

export const SIGN_IN_RATE_LIMIT = 10;
export const SIGN_IN_WINDOW_MS = 5 * 60 * 1000;

export function consumeRateLimit(
  key: string,
  limit = SIGN_IN_RATE_LIMIT,
  windowMs = SIGN_IN_WINDOW_MS,
  now = Date.now(),
): { ok: true } | { ok: false; retryAfterSec: number } {
  const current = windows.get(key);
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (current.count >= limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { ok: true };
}

export function resetRateLimitForTests(): void {
  windows.clear();
}

/**
 * X-Forwarded-For / X-Real-IP are attacker-controlled unless a trusted
 * reverse proxy sets them (TRUSTED_PROXY=true). Without one, every request
 * collapses to the same 'direct' key so a client cannot mint a fresh rate
 * limit bucket per attempt by rotating the header. The sign-in throttle
 * additionally keeps a per-email bucket that is independent of the IP.
 */
export function clientIp(request: Request): string {
  // Cloudflare's edge sets cf-connecting-ip itself and overwrites any client-sent value,
  // while it appends to a client-sent X-Forwarded-For, so only that header is trusted there.
  if (process.env.TRUSTED_PROXY === 'cloudflare') return request.headers.get('cf-connecting-ip')?.trim() || 'direct';
  if (trustedProxy()) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      const first = forwarded.split(',')[0]?.trim();
      if (first) return first;
    }
    const real = request.headers.get('x-real-ip');
    if (real) return real;
  }
  return 'direct';
}
