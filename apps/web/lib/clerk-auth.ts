import { NextResponse } from 'next/server';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { DomainError } from '@multiplayer/domain';
import { clerkVerifiedIdentity, type AppContract } from '@multiplayer/server';
import { Webhook } from 'svix';
import { assertRequestOrigin, errorResponse, sessionResponse } from './supabase-auth-handlers';
import { clientIp } from './rate-limit';

/*
 * Clerk proves who the person is; the app keeps its own session cookie. The browser sends its
 * Clerk session token once, same-origin; the server verifies it, reads the user from Clerk's Backend
 * API, and issues an app session linked to that Clerk session. Clerk's webhooks end the linked
 * app sessions when the Clerk session or user ends.
 */

export interface ClerkGateway {
  /** Verifies a Clerk session token and returns its user and session ids. Throws when invalid. */
  verifySessionToken(token: string): Promise<{ userId: string; sessionId: string }>;
  /** The Backend API user, as JSON. */
  getUser(userId: string): Promise<unknown>;
}

function appOrigin(env: NodeJS.Dict<string>): string {
  return new URL(env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').origin;
}

export function configuredClerkGateway(env: NodeJS.Dict<string> = process.env): ClerkGateway {
  const secretKey = env.CLERK_SECRET_KEY ?? '';
  if (!secretKey) throw new Error('AUTH_MODE=clerk requires CLERK_SECRET_KEY');
  const client = createClerkClient({ secretKey });
  return {
    async verifySessionToken(token) {
      const payload = await verifyToken(token, { secretKey, authorizedParties: [appOrigin(env)] });
      const userId = typeof payload.sub === 'string' ? payload.sub : '';
      const sessionId = typeof payload.sid === 'string' ? payload.sid : '';
      // The token outlives a sign-out by up to a minute; only a live, finished session may sign in.
      const session = await client.sessions.getSession(sessionId);
      if (session.status !== 'active' || session.userId !== userId) throw new Error('Clerk session is not active');
      return { userId, sessionId };
    },
    async getUser(userId) {
      const user = await client.users.getUser(userId);
      return user.raw ?? user;
    },
  };
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = (await request.json()) as unknown;
    return value != null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function handleClerkExchange(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: { gateway?: ClerkGateway; env?: NodeJS.Dict<string> } = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const body = await jsonBody(request);
  const token = typeof body.token === 'string' ? body.token : '';
  try {
    const gateway = options.gateway ?? configuredClerkGateway(options.env);
    let verified: { userId: string; sessionId: string };
    try {
      if (!token) throw new Error('missing token');
      verified = await gateway.verifySessionToken(token);
    } catch {
      throw new DomainError('UNAUTHORIZED', 'The Clerk session could not be verified');
    }
    const identity = clerkVerifiedIdentity(await gateway.getUser(verified.userId), verified.sessionId);
    if (identity.subject !== verified.userId) throw new DomainError('UNAUTHORIZED', 'The Clerk session could not be verified');
    const result = await app.completeSupabaseSignIn({
      identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const response = sessionResponse(request, result, body.next);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

const SESSION_END_EVENTS = new Set(['session.ended', 'session.removed', 'session.revoked']);

export async function handleClerkWebhook(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: { secret?: string; env?: NodeJS.Dict<string> } = {},
): Promise<Response> {
  const secret = options.secret ?? (options.env ?? process.env).CLERK_WEBHOOK_SIGNING_SECRET ?? '';
  if (!secret) return NextResponse.json({ error: { code: 'UNAVAILABLE', message: 'Webhook not configured' } }, { status: 503 });
  const payload = await request.text();
  let event: { type?: unknown; data?: { id?: unknown } };
  try {
    // verify throws on a bad signature or timestamp; this svix version returns nothing, so parse after.
    new Webhook(secret).verify(payload, {
      'svix-id': request.headers.get('svix-id') ?? '',
      'svix-timestamp': request.headers.get('svix-timestamp') ?? '',
      'svix-signature': request.headers.get('svix-signature') ?? '',
    });
    event = JSON.parse(payload) as typeof event;
  } catch {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid signature' } }, { status: 401 });
  }
  const type = typeof event.type === 'string' ? event.type : '';
  const id = typeof event.data?.id === 'string' ? event.data.id : '';
  let revoked = 0;
  try {
    if (SESSION_END_EVENTS.has(type) && id) {
      revoked = await app.revokeExternalSessions({ provider: 'clerk', externalSessionId: id });
    } else if (type === 'user.deleted' && id) {
      revoked = await app.revokeExternalSessions({ provider: 'clerk', userSubject: id });
    } else {
      return NextResponse.json({ received: true, revoked: 0 });
    }
    // Always, even when nothing new was revoked: a redelivery must persist an earlier failed write.
    await persist(app);
  } catch (error) {
    return errorResponse(error);
  }
  return NextResponse.json({ received: true, revoked });
}
