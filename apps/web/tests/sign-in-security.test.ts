import { MultiplayerApp, seedApp, DEMO_PASSWORD } from '@multiplayer/server';
import { afterEach, expect, test, vi } from 'vitest';
import { OriginError, assertSameOrigin } from '../lib/origin';
import { SIGN_IN_RATE_LIMIT, clientIp, consumeRateLimit, resetRateLimitForTests } from '../lib/rate-limit';
import { AUTH_REQUEST_BODY_BYTES } from '../lib/request-body';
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

function streamedSignInRequest(bytes: Uint8Array): Request {
  let offset = 0;
  return new Request('http://localhost:3000/api/v1/auth/sign-in', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      'content-type': 'application/json',
      'content-length': '1',
    },
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset === bytes.byteLength) {
          controller.close();
          return;
        }
        const end = Math.min(offset + 4096, bytes.byteLength);
        controller.enqueue(bytes.slice(offset, end));
        offset = end;
      },
    }),
    duplex: 'half',
  } as RequestInit);
}

function independentlyBrandedError(code: string, message: string): Error {
  const error = Object.assign(new Error(message), { name: 'DomainError', code, details: {} });
  Object.defineProperty(error, Symbol.for('@multiplayer/domain/DomainError'), { value: true });
  return error;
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

test('malformed and oversized sign-in bodies fail before credential verification', async () => {
  const signIn = vi.fn();
  const app = { signIn } as never;
  const malformed = new Request('http://localhost:3000/api/v1/auth/sign-in', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      'content-type': 'application/json',
    },
    body: '{',
  });
  expect((await handleSignInRequest(malformed, app, async () => {})).status).toBe(400);

  const oversized = streamedSignInRequest(new Uint8Array(AUTH_REQUEST_BODY_BYTES + 1));
  expect((await handleSignInRequest(oversized, app, async () => {})).status).toBe(413);
  expect(signIn).not.toHaveBeenCalled();
});

test('sign-in maps a domain error from another module copy', async () => {
  const error = independentlyBrandedError('UNAUTHORIZED', 'Invalid credentials');
  const app = { signIn: async () => Promise.reject(error) };

  const response = await handleSignInRequest(
    signInRequest('http://localhost:3000', 'foreign-domain-error@local.test'),
    app as never,
    async () => {},
  );

  expect(response.status).toBe(401);
  await expect(response.json()).resolves.toEqual({
    error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
  });
});

test('sign-in propagates an unbranded domain-shaped error', async () => {
  const error = Object.assign(new Error('Invalid credentials'), { name: 'DomainError', code: 'UNAUTHORIZED' });
  const app = { signIn: async () => Promise.reject(error) };

  await expect(
    handleSignInRequest(
      signInRequest('http://localhost:3000', 'unbranded-error@local.test'),
      app as never,
      async () => {},
    ),
  ).rejects.toBe(error);
});

test('successful sign-in sets a firm session cookie', async () => {
  const app = await seedApp();
  const res = await handleSignInRequest(signInRequest('http://localhost:3000'), app, async () => {});
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/app');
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

test('ordinary URL-encoded form sign-in remains supported', async () => {
  const app = await seedApp();
  const form = new URLSearchParams({ email: 'alice@local.test', password: DEMO_PASSWORD });
  const response = await handleSignInRequest(
    new Request('http://localhost:3000/api/v1/auth/sign-in', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form,
    }),
    app,
    async () => {},
  );
  expect(response.status).toBe(303);
  expect(response.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=`);
});

test('sign-in keeps the browser origin when the framework normalizes the request URL', async () => {
  const app = await seedApp();
  const browserOrigin = 'http://127.0.0.1:3100';
  const request = signInRequest(browserOrigin, 'alice@local.test', DEMO_PASSWORD, {
    host: '127.0.0.1:3100',
  });
  const response = await handleSignInRequest(request, app, async () => {});
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('/app');
  expect(new URL(response.headers.get('location')!, browserOrigin).origin).toBe(browserOrigin);
  expect(response.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=`);
});
