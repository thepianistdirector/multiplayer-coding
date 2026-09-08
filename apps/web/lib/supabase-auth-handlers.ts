import { NextResponse } from 'next/server';
import { isDomainError } from '@multiplayer/domain';
import type { AppContract, AuthSessionResult, SupabaseAuthClient } from '@multiplayer/server';
import { afterAuthDestination, CONVERSATION_RETURN_COOKIE, conversationReturnCookie, authReturnPath } from './auth-return';
import { OriginError, assertSameOrigin } from './origin';
import { clientIp } from './rate-limit';
import { RequestBodyError, readBoundedFields } from './request-body';
import { SESSION_COOKIE, readSessionToken, sessionCookieOptions } from './session';
import { configuredSupabaseAuthClient, supabaseCallbackUrl } from './supabase';

interface HandlerOptions {
  client?: SupabaseAuthClient;
  env?: NodeJS.Dict<string>;
}

function errorResponse(error: unknown): Response {
  if (error instanceof RequestBodyError) {
    return NextResponse.json(
      {
        error: {
          code: error.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT',
          message: error.status === 413 ? 'Request body is too large' : 'Invalid request body',
        },
      },
      { status: error.status },
    );
  }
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

function assertRequestOrigin(request: Request): Response | null {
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
  return readBoundedFields(request);
}

function sessionResponse(request: Request, result: AuthSessionResult, next?: unknown): NextResponse {
  const redirectTo = afterAuthDestination(result.user, next, result.redirectTo);
  const wantsJson = (request.headers.get('content-type') ?? '').includes('application/json');
  const response = wantsJson
    ? NextResponse.json({ status: 'signed_in', user: result.user, redirectTo })
    : new NextResponse(null, { status: 303, headers: { Location: redirectTo } });
  response.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
  return response;
}

function client(options: HandlerOptions): SupabaseAuthClient {
  return options.client ?? configuredSupabaseAuthClient(options.env);
}

export async function handleSupabaseSignUp(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  try {
    const body = await fields(request);
    const signedUp = await client(options).signUp({
      email: body.email ?? '',
      password: body.password ?? '',
      redirectTo: supabaseCallbackUrl(options.env),
    });
    if (!signedUp.session) {
      const response = NextResponse.json({ status: 'confirmation_required' }, { status: 202 });
      const next = authReturnPath(body.next);
      response.cookies.set(CONVERSATION_RETURN_COOKIE, next ?? '', { ...sessionCookieOptions(), maxAge: next ? 600 : 0 });
      return response;
    }
    const result = await app.completeSupabaseSignIn({
      identity: signedUp.session.identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const response = sessionResponse(request, result, body.next);
    response.cookies.set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleSupabasePasswordSignIn(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  try {
    const body = await fields(request);
    const session = await client(options).signInWithPassword(body.email ?? '', body.password ?? '');
    const result = await app.completeSupabaseSignIn({
      identity: session.identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    return sessionResponse(request, result, body.next);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleSupabaseCallback(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  try {
    const body = await fields(request);
    const auth = client(options);
    const accessToken = body.accessToken ?? '';
    if (body.newPassword) await auth.updatePassword(accessToken, body.newPassword);
    const identity = await auth.verifyAccessToken(accessToken);
    // A navigated callback URL is not evidence that this browser intended to
    // sign in as its token's owner. Preview the verified account without writes.
    if (!body.newPassword && body.confirmAccount !== 'true') {
      return NextResponse.json(
        { status: 'account_confirmation_required', email: identity.email },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const result = await app.completeSupabaseSignIn({
      identity,
      ...(body.newPassword ? { passwordRecovery: true as const } : {}),
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const next = body.newPassword ? null : conversationReturnCookie(request.headers.get('cookie'));
    const response = sessionResponse(request, result, next);
    response.cookies.set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleSupabaseRecovery(
  request: Request,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  try {
    const body = await fields(request);
    await client(options).requestPasswordRecovery(body.email ?? '', supabaseCallbackUrl(options.env));
    return NextResponse.json({ status: 'recovery_requested' }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleSupabaseOnboarding(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, { status: 401 });
  try {
    const body = await fields(request);
    const user = await app.claimUsername(token, body.username ?? '');
    await persist(app);
    return NextResponse.json({ status: 'ready', user, redirectTo: afterAuthDestination(user, body.next) });
  } catch (error) {
    return errorResponse(error);
  }
}

export function supabaseGitHubAuthorizeResponse(options: HandlerOptions = {}, destination?: unknown): Response {
  const authorizeUrl = client(options).githubAuthorizeUrl(supabaseCallbackUrl(options.env));
  const response = new NextResponse(null, { status: 303, headers: { Location: authorizeUrl } });
  const next = authReturnPath(destination);
  response.cookies.set(CONVERSATION_RETURN_COOKIE, next ?? '', { ...sessionCookieOptions(), maxAge: next ? 600 : 0 });
  return response;
}
