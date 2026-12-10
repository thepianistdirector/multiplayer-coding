import { NextResponse } from 'next/server';
import { isDomainError } from '@multiplayer/domain';
import type { AppContract, AuthSessionResult } from '@multiplayer/server';
import { afterAuthDestination } from './auth-return';
import { OriginError, assertSameOrigin } from './origin';
import { SESSION_COOKIE, readSessionToken, sessionCookieOptions } from './session';

export function errorResponse(error: unknown): Response {
  if (isDomainError(error)) {
    const status =
      error.code === 'UNAUTHORIZED'
        ? 401
        : error.code === 'CONFLICT'
          ? 409
          : error.code === 'PROVIDER_LIMIT'
            ? 429
            : 400;
    return NextResponse.json({ error: { code: error.code, message: error.message } }, { status });
  }
  throw error;
}

export function assertRequestOrigin(request: Request): Response | null {
  try {
    assertSameOrigin(request, { required: true });
    return null;
  } catch (error) {
    if (error instanceof OriginError) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Invalid origin' } }, { status: 403 });
    }
    throw error;
  }
}

async function fields(request: Request): Promise<Record<string, string>> {
  if ((request.headers.get('content-type') ?? '').includes('application/json')) {
    const value = (await request.json()) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, String(item ?? '')]));
  }
  const form = await request.formData();
  return Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
}

export function sessionResponse(request: Request, result: AuthSessionResult, next?: unknown): NextResponse {
  const redirectTo = afterAuthDestination(result.user, next, result.redirectTo);
  const wantsJson = (request.headers.get('content-type') ?? '').includes('application/json');
  const response = wantsJson
    ? NextResponse.json({ status: 'signed_in', user: result.user, redirectTo })
    : new NextResponse(null, { status: 303, headers: { Location: redirectTo } });
  response.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
  return response;
}

/** The signed-in person picks their username, once. */
export async function handleUsernameClaim(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, { status: 401 });
  const body = await fields(request);
  try {
    const user = await app.claimUsername(token, body.username ?? '');
    await persist(app);
    return NextResponse.json({ status: 'ready', user, redirectTo: afterAuthDestination(user, body.next) });
  } catch (error) {
    return errorResponse(error);
  }
}
