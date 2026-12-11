import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { POST } from '../app/api/v1/gauntlet/reconcile/route';
import { cachedPublicRead } from '../lib/public-read-cache';

/*
 * The scheduled Gauntlet recovery: a secret-protected endpoint a scheduler calls so a
 * check whose publish failed is finished without waiting for GitHub's next delivery.
 */

const state = vi.hoisted(() => ({
  app: null as unknown,
  saveApp: vi.fn(),
}));

vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: (...args: unknown[]) => state.saveApp(...args),
}));

const SECRET = 'a'.repeat(24) + '-reconcile-secret-for-tests';
const RECONCILED = [{ pullNumber: 1, status: 'BOUNCED', publishState: 'PUBLISHED' }];

function request(authorization?: string): Request {
  return new Request('http://localhost/api/v1/gauntlet/reconcile', {
    method: 'POST',
    headers: authorization === undefined ? {} : { authorization },
  });
}

describe('POST /api/v1/gauntlet/reconcile', () => {
  let reconcileGauntlet: ReturnType<typeof vi.fn>;
  let releaseExpiredClaims: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    reconcileGauntlet = vi.fn(async () => RECONCILED);
    releaseExpiredClaims = vi.fn(async () => 2);
    state.app = { reconcileGauntlet, releaseExpiredClaims };
    state.saveApp.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('is unavailable until a real secret is configured', async () => {
    for (const value of [undefined, '', '   ', 'short-secret']) {
      vi.stubEnv('GAUNTLET_RECONCILE_SECRET', value as string);
      const response = await POST(request(`Bearer ${value ?? ''}`));
      expect(response.status).toBe(503);
    }
    expect(reconcileGauntlet).not.toHaveBeenCalled();
  });

  test('refuses a missing or wrong secret without reconciling', async () => {
    vi.stubEnv('GAUNTLET_RECONCILE_SECRET', SECRET);
    for (const header of [undefined, '', SECRET, `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(1)}`, `Basic ${SECRET}`]) {
      const response = await POST(request(header));
      expect(response.status).toBe(401);
    }
    expect(reconcileGauntlet).not.toHaveBeenCalled();
    expect(releaseExpiredClaims).not.toHaveBeenCalled();
    expect(state.saveApp).not.toHaveBeenCalled();
  });

  test('reconciles unfinished runs, ends expired claims, saves, and lists the outcomes', async () => {
    await cachedPublicRead('board', async () => 'claimed');
    vi.stubEnv('GAUNTLET_RECONCILE_SECRET', SECRET);
    const response = await POST(request(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, reconciled: RECONCILED, releasedClaims: 2 });
    expect(reconcileGauntlet).toHaveBeenCalledWith(25);
    expect(releaseExpiredClaims).toHaveBeenCalledOnce();
    await expect(cachedPublicRead('board', async () => 'open')).resolves.toBe('open');
    expect(reconcileGauntlet.mock.invocationCallOrder[0]!).toBeLessThan(state.saveApp.mock.invocationCallOrder[0]!);
  });
});
