import { describe, expect, it, vi } from 'vitest';

import { Webhook } from 'svix';
import { handleClerkExchange, handleClerkWebhook, type ClerkGateway } from '../lib/clerk-auth';
import { createTestApp, countRows, testQuery } from '../../../packages/server/tests/helpers/test-app';

const userId = 'user_2NNEqL2nrIRdJ194ndJqAHwEfxC';
const clerkUser = {
  id: userId,
  primary_email_address_id: 'idn_primary',
  email_addresses: [
    { id: 'idn_other', email_address: 'other@example.com', verification: { status: 'verified' } },
    { id: 'idn_primary', email_address: 'Builder@Example.com', verification: { status: 'verified' } },
  ],
  first_name: 'Example',
  last_name: 'Builder',
  external_accounts: [{ provider: 'oauth_github' }],
};
const secret = `whsec_${Buffer.from('k'.repeat(32)).toString('base64')}`;
const persist = async () => undefined;

function exchange(body: Record<string, unknown>, origin = 'https://app.example'): Request {
  return new Request('https://app.example/api/v1/auth/clerk/exchange', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(body),
  });
}

function gateway(overrides: Partial<ClerkGateway> = {}): ClerkGateway {
  return {
    verifySessionToken: vi.fn(async (token: string) => {
      if (token !== 'good-token') throw new Error('bad token');
      return { userId, sessionId: 'sess_one' };
    }),
    getUser: vi.fn(async () => clerkUser),
    ...overrides,
  };
}

function webhook(event: unknown, signingSecret = secret): Request {
  const payload = JSON.stringify(event);
  const at = new Date();
  const signature = new Webhook(signingSecret).sign('msg_1', at, payload);
  return new Request('https://app.example/api/v1/auth/clerk/webhook', {
    method: 'POST',
    headers: {
      'svix-id': 'msg_1',
      'svix-timestamp': String(Math.floor(at.getTime() / 1000)),
      'svix-signature': signature,
    },
    body: payload,
  });
}

describe('Clerk session exchange', () => {
  it('issues an app session for the verified Clerk user, from its verified primary address', async () => {
    const app = await createTestApp();
    const response = await handleClerkExchange(exchange({ token: 'good-token', next: '/explore' }), app, persist, {
      gateway: gateway(),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { id: string; email: string } };
    expect(body.user.id).toBe(`usr_clerk_${userId}`);
    expect(response.headers.get('set-cookie')).toMatch(/mp_session=/);
    expect(await testQuery('SELECT email FROM users WHERE id = $1', [body.user.id])).toEqual([{ email: 'builder@example.com' }]);
    expect(await testQuery('SELECT provider, external_session_id AS id FROM external_session_links')).toEqual([{ provider: 'clerk', id: 'sess_one' }]);
  });

  it('refuses a token Clerk does not verify, a cross-site post, and an unverified address', async () => {
    const app = await createTestApp();
    expect((await handleClerkExchange(exchange({ token: 'forged' }), app, persist, { gateway: gateway() })).status).toBe(401);
    expect((await handleClerkExchange(exchange({}), app, persist, { gateway: gateway() })).status).toBe(401);
    expect(
      (await handleClerkExchange(exchange({ token: 'good-token' }, 'https://evil.example'), app, persist, { gateway: gateway() }))
        .status,
    ).toBe(403);
    const unverified = gateway({
      getUser: vi.fn(async () => ({
        ...clerkUser,
        email_addresses: [{ id: 'idn_primary', email_address: 'builder@example.com', verification: { status: 'unverified' } }],
      })),
    });
    expect((await handleClerkExchange(exchange({ token: 'good-token' }), app, persist, { gateway: unverified })).status).toBe(401);
    expect(await countRows('sessions')).toBe(0);
  });
});

describe('Clerk webhooks', () => {
  async function signedInApp() {
    const app = await createTestApp();
    const response = await handleClerkExchange(exchange({ token: 'good-token' }), app, persist, { gateway: gateway() });
    const token = /mp_session=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1] ?? '';
    return { app, token };
  }

  it('ends the app session when its Clerk session ends', async () => {
    const { app, token } = await signedInApp();
    await expect(app.sessionUser(token)).resolves.not.toBeNull();
    const response = await handleClerkWebhook(webhook({ type: 'session.ended', data: { id: 'sess_one' } }), app, persist, { secret });
    await expect(response.json()).resolves.toEqual({ received: true, revoked: 1 });
    await expect(app.sessionUser(token)).resolves.toBeNull();
  });

  it('persists a redelivered revocation even when nothing new is revoked', async () => {
    const { app } = await signedInApp();
    const save = vi.fn(async () => undefined);
    const event = { type: 'session.ended', data: { id: 'sess_one' } };
    await handleClerkWebhook(webhook(event), app, save, { secret });
    await handleClerkWebhook(webhook(event), app, save, { secret });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('ends every app session of a deleted Clerk user', async () => {
    const { app, token } = await signedInApp();
    const response = await handleClerkWebhook(webhook({ type: 'user.deleted', data: { id: userId } }), app, persist, { secret });
    await expect(response.json()).resolves.toEqual({ received: true, revoked: 1 });
    await expect(app.sessionUser(token)).resolves.toBeNull();
  });

  it('rejects an unsigned or wrongly signed event without touching sessions', async () => {
    const { app, token } = await signedInApp();
    const forged = webhook({ type: 'user.deleted', data: { id: userId } }, `whsec_${Buffer.from('x'.repeat(32)).toString('base64')}`);
    expect((await handleClerkWebhook(forged, app, persist, { secret })).status).toBe(401);
    expect((await handleClerkWebhook(webhook({ type: 'user.deleted', data: { id: userId } }), app, persist, { secret: '' })).status).toBe(503);
    await expect(app.sessionUser(token)).resolves.not.toBeNull();
  });

  it('acknowledges events it does not act on', async () => {
    const { app } = await signedInApp();
    const response = await handleClerkWebhook(webhook({ type: 'user.updated', data: { id: userId } }), app, persist, { secret });
    await expect(response.json()).resolves.toEqual({ received: true, revoked: 0 });
  });
});
