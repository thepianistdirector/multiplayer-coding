import { NextResponse } from 'next/server';
import { isDomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { OriginError, assertSameOrigin } from './origin';
import { SIGN_IN_RATE_LIMIT, SIGN_IN_WINDOW_MS, clientIp, consumeRateLimit } from './rate-limit';
import { SESSION_COOKIE, sessionCookieOptions } from './session';

async function readCredentials(request: Request): Promise<{ email: string; password: string }> {
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const body = (await request.json()) as { email?: string; password?: string };
    return { email: String(body.email ?? ''), password: String(body.password ?? '') };
  }
  const form = await request.formData();
  return { email: String(form.get('email') ?? ''), password: String(form.get('password') ?? '') };
}

export async function handleSignInRequest(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
): Promise<Response> {
  try {
    assertSameOrigin(request, { required: true });
  } catch (error) {
    if (error instanceof OriginError) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Invalid origin' } }, { status: 403 });
    }
    throw error;
  }

  const { email, password } = await readCredentials(request);
  // Two independent buckets: the per-email one holds even when the IP key is
  // not attributable (spoofed forwarded headers collapse to 'direct').
  const normalizedEmail = email.toLowerCase();
  const byIp = consumeRateLimit(`ip:${clientIp(request)}:${normalizedEmail}`, SIGN_IN_RATE_LIMIT, SIGN_IN_WINDOW_MS);
  const byEmail = consumeRateLimit(`email:${normalizedEmail}`, SIGN_IN_RATE_LIMIT, SIGN_IN_WINDOW_MS);
  if (!byIp.ok || !byEmail.ok) {
    const retryAfterSec = Math.max(byIp.ok ? 0 : byIp.retryAfterSec, byEmail.ok ? 0 : byEmail.retryAfterSec);
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'Too many attempts' } },
      { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
    );
  }

  try {
    const result = await app.signIn(email, password);
    await persist(app);
    // The framework may normalize request.url to an internal host. A relative
    // redirect keeps the browser on the origin that received its session cookie.
    const response = new NextResponse(null, { status: 303, headers: { Location: '/app' } });
    response.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
    return response;
  } catch (error) {
    if (isDomainError(error)) {
      return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: 401 });
    }
    throw error;
  }
}
