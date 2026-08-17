import { MultiplayerApp, seedApp, DEMO_PASSWORD } from '@multiplayer/server';
import { afterEach, expect, test } from 'vitest';
import { OriginError, assertSameOrigin } from '../lib/origin';
import { SIGN_IN_RATE_LIMIT, clientIp, consumeRateLimit, resetRateLimitForTests } from '../lib/rate-limit';
import { SESSION_COOKIE, SESSION_MAX_AGE_SEC, sessionCookieOptions } from '../lib/session';
import { handleSignInRequest } from '../lib/sign-in';

afterEach(() => {
  resetRateLimitForTests();
  delete process.env.TRUSTED_PROXY;
});

function signInRequest(
  origin: string,
  email = 'alice@local.test',
  password = DEMO_PASSWORD,
  extraHeaders: Record<string, string> = {},
) {
  return new Request('http://localhost:3000/api/v1/auth/sign-in', {
    method: 'POST',
    headers: {
      origin,
      host: 'localhost:3000',
      'content-type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify({ email, password }),
  });
}

test('eleventh sign-in attempt is 429', async () => {
  const key = '203.0.113.9:alice@local.test';
  for (let i = 0; i < SIGN_IN_RATE_LIMIT; i += 1) {
    expect(consumeRateLimit(key).ok).toBe(true);
  }
  const blocked = consumeRateLimit(key);
  expect(blocked.ok).toBe(false);
  if (!blocked.ok) expect(blocked.retryAfterSec).toBeGreaterThan(0);

  const app = await seedApp();
  for (let i = 0; i < SIGN_IN_RATE_LIMIT; i += 1) {
    const res = await handleSignInRequest(signInRequest('http://localhost:3000', 'bob@local.test', 'wrong'), app, async () => {});
    expect(res.status).toBe(401);
  }
  const eleventh = await handleSignInRequest(
    signInRequest('http://localhost:3000', 'bob@local.test', 'wrong'),
    app,
    async () => {},
  );
  expect(eleventh.status).toBe(429);
});

test('rotating X-Forwarded-For does not mint new rate limit buckets', async () => {
  const app = await seedApp();
  for (let i = 0; i < SIGN_IN_RATE_LIMIT; i += 1) {
    const res = await handleSignInRequest(
      signInRequest('http://localhost:3000', 'bob@local.test', 'wrong', { 'x-forwarded-for': `10.0.${i}.${i}` }),
      app,
      async () => {},
    );
    expect(res.status).toBe(401);
  }
  const eleventh = await handleSignInRequest(
    signInRequest('http://localhost:3000', 'bob@local.test', 'wrong', { 'x-forwarded-for': '10.9.9.9' }),
    app,
    async () => {},
  );
  expect(eleventh.status).toBe(429);
});

test('per-email bucket throttles even when the proxy is trusted and IPs rotate', async () => {
  process.env.TRUSTED_PROXY = 'true';
  const app = await seedApp();
  for (let i = 0; i < SIGN_IN_RATE_LIMIT; i += 1) {
    const res = await handleSignInRequest(
      signInRequest('http://localhost:3000', 'bob@local.test', 'wrong', { 'x-forwarded-for': `172.16.${i}.1` }),
      app,
      async () => {},
    );
    expect(res.status).toBe(401);
  }
  const eleventh = await handleSignInRequest(
    signInRequest('http://localhost:3000', 'bob@local.test', 'wrong', { 'x-forwarded-for': '172.16.99.1' }),
    app,
    async () => {},
  );
  expect(eleventh.status).toBe(429);
});

test('forwarded headers are ignored unless TRUSTED_PROXY=true', () => {
  const spoofed = new Request('http://localhost:3000/x', {
    headers: { 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '203.0.113.8' },
  });
  expect(clientIp(spoofed)).toBe('direct');
  process.env.TRUSTED_PROXY = 'true';
  expect(clientIp(spoofed)).toBe('203.0.113.7');
});

test('X-Forwarded-Host cannot whitelist a foreign origin', async () => {
  const forged = new Request('http://localhost:3000/api/v1/auth/sign-in', {
    method: 'POST',
    headers: {
      origin: 'https://evil.test',
      host: 'localhost:3000',
      'x-forwarded-host': 'evil.test',
    },
  });
  expect(() => assertSameOrigin(forged)).toThrow(OriginError);

  const app = new MultiplayerApp();
  const res = await handleSignInRequest(
    signInRequest('https://evil.test', 'alice@local.test', DEMO_PASSWORD, { 'x-forwarded-host': 'evil.test' }),
    app,
    async () => {},
  );
  expect(res.status).toBe(403);
});

test('cross-origin sign-in is 403', async () => {
  const app = new MultiplayerApp();
  const res = await handleSignInRequest(signInRequest('http://evil.example'), app, async () => {});
  expect(res.status).toBe(403);
  expect(assertSameOrigin).toBeDefined();
  expect(() =>
    assertSameOrigin(
      new Request('http://localhost:3000/api/v1/auth/sign-in', {
        method: 'POST',
        headers: { origin: 'http://evil.example', host: 'localhost:3000' },
      }),
    ),
  ).toThrow(OriginError);
});

test('successful sign-in sets a firm session cookie', async () => {
  const app = await seedApp();
  const res = await handleSignInRequest(signInRequest('http://localhost:3000'), app, async () => {});
  expect(res.status).toBe(303);
  const cookie = res.headers.get('set-cookie') ?? '';
  expect(cookie).toContain(`${SESSION_COOKIE}=`);
  expect(cookie.toLowerCase()).toContain('httponly');
  expect(cookie.toLowerCase()).toContain('samesite=lax');
  expect(cookie).toMatch(/path=\//i);
  expect(cookie).toMatch(new RegExp(`max-age=${SESSION_MAX_AGE_SEC}`, 'i'));
  const options = sessionCookieOptions();
  expect(options.httpOnly).toBe(true);
  expect(options.sameSite).toBe('lax');
  expect(options.path).toBe('/');
  expect(options.maxAge).toBe(SESSION_MAX_AGE_SEC);
  expect(options.secure).toBe(process.env.NODE_ENV === 'production');
});
