import { NextResponse } from 'next/server';
import { isDomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { assertSameOrigin, OriginError } from './origin';
import { SESSION_COOKIE, sessionCookieOptions } from './session';

export const SIGNED_OUT_PATH = '/auth/sign-in?notice=signed-out';

export async function handleSignOutRequest(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  token: string | null,
): Promise<Response> {
  try {
    assertSameOrigin(request, { required: true });
  } catch (error) {
    if (error instanceof OriginError) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Invalid origin' } }, { status: 403 });
    }
    throw error;
  }

  if (token) {
    try {
      try {
        await app.signOut(token);
      } catch (error) {
        // An expired or already ended session needs no further revocation.
        if (!isDomainError(error) || error.code !== 'UNAUTHORIZED') throw error;
      }
      // Persist even on retry: an earlier file write may have failed after revocation.
      await persist(app);
    } catch {
      return NextResponse.json(
        { error: { code: 'UNAVAILABLE', message: 'Sign out could not be confirmed. Try again.' } },
        { status: 503 },
      );
    }
  }

  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json')
    || (request.headers.get('content-type') ?? '').includes('application/json');
  const response = wantsJson
    ? NextResponse.json({ status: 'signed_out', redirectTo: SIGNED_OUT_PATH })
    : new NextResponse(null, { status: 303, headers: { Location: SIGNED_OUT_PATH } });
  response.cookies.set(SESSION_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
