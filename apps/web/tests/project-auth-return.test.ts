import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PublicProjectPage from '../app/projects/[projectSlug]/page';
import SignInPage from '../app/auth/sign-in/page';
import SignUpPage from '../app/auth/sign-up/page';
import { StartCampaign } from '../components/tanduna/StartCampaign';
import { afterAuthDestination, authReturnEntry } from '../lib/auth-return';
import { handleSignInRequest } from '../lib/sign-in';
import { handleUsernameClaim } from '../lib/auth-http';
import { handleClerkExchange, type ClerkGateway } from '../lib/clerk-auth';
import { createTestApp, createSeededTestApp, countRows, testQuery } from '../../../packages/server/tests/helpers/test-app';

const state = vi.hoisted(() => ({
  app: null as unknown,
  token: null as string | null,
  persist: vi.fn(async () => {}),
}));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: async () => state.persist(),
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => null, requireActor: vi.fn() }));
vi.mock('../lib/session', () => ({
  SESSION_COOKIE: 'mp_session',
  readSessionToken: async () => state.token,
  sessionCookieOptions: () => ({
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    maxAge: 2592000,
    path: '/',
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const projectPath = '/projects/neon-colony';
const creationPath = '/app/projects/new';
const clerkId = 'user_2ProjectReturn000000000000';
const gateway: ClerkGateway = {
  verifySessionToken: async () => ({ userId: clerkId, sessionId: 'sess_project' }),
  getUser: async () => ({
    id: clerkId,
    primary_email_address_id: 'idn',
    email_addresses: [
      { id: 'idn', email_address: 'project-return@local.test', verification: { status: 'verified' } },
    ],
  }),
};

function request(path: string, data: Record<string, string>) {
  return new Request(`https://app.test${path}`, {
    method: 'POST',
    headers: { origin: 'https://app.test', 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
}

describe('project intent through sign-in and onboarding', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    state.token = null;
    state.app = null;
    state.persist.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('carries the actual project join CTA into sign-in without granting membership', async () => {
    const app = await createSeededTestApp();
    state.app = app;
    const saved = () => testQuery('SELECT * FROM project_members ORDER BY project_id, user_id');
    const memberships = await saved();
    const html = renderToStaticMarkup(
      await PublicProjectPage({ params: Promise.resolve({ projectSlug: 'neon-colony' }) }),
    );
    expect(html).toContain(`href="/auth/sign-in?next=${encodeURIComponent(projectPath)}"`);
    expect(await saved()).toEqual(memberships);
  });

  it('keeps the campaign creation destination in the anonymous creator CTA', () => {
    const html = renderToStaticMarkup(createElement(StartCampaign, { viewer: null }));
    expect(html).toContain(`href="/auth/sign-up?next=${encodeURIComponent(creationPath)}"`);
  });

  it.each([projectPath, creationPath])(
    'keeps %s in the sign-in form and on the way over from sign-up',
    async (destination) => {
      const signIn = renderToStaticMarkup(
        await SignInPage({ searchParams: Promise.resolve({ next: destination }) }),
      );
      const signUp = renderToStaticMarkup(
        await SignUpPage({ searchParams: Promise.resolve({ next: destination }) }),
      );
      expect(signIn).toContain(`name="next" value="${destination}"`);
      expect(signUp).toContain(`/auth/sign-in?next=${encodeURIComponent(destination)}`);
      expect(signIn).toMatch(/<a[^>]*href="\/auth\/sign-in"[^>]*>Continue without returning<\/a>/);
    },
  );

  it.each([projectPath, creationPath])(
    'returns native password sign-in to %s after saving the session',
    async (destination) => {
      const app = await createTestApp();
      await app.createSeedUser({
        id: 'visitor',
        email: 'project-visitor@local.test',
        username: 'project_visitor',
        displayName: 'Visitor',
        password: 'password123',
      });
      const response = await handleSignInRequest(
        new Request('https://app.test/api/v1/auth/sign-in', {
          method: 'POST',
          headers: { origin: 'https://app.test' },
          body: new URLSearchParams({
            email: 'project-visitor@local.test',
            password: 'password123',
            next: destination,
          }),
        }),
        app,
        state.persist,
      );
      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe(destination);
      const token = decodeURIComponent(
        response.headers.get('set-cookie')!.match(/mp_session=([^;]+)/)![1]!,
      );
      expect(await app.sessionUser(token)).toMatchObject({ id: 'visitor' });
      expect(state.persist).toHaveBeenCalledOnce();
      expect(await countRows('project_members')).toBe(0);
    },
  );

  it('retains the destination through a failed password attempt and an explicit retry', async () => {
    const app = await createTestApp();
    await app.createSeedUser({
      id: 'retry',
      email: 'project-retry@local.test',
      username: 'project_retry',
      displayName: 'Retry',
      password: 'password123',
    });
    const payload = { email: 'project-retry@local.test', password: 'wrong', next: projectPath };
    const failed = await handleSignInRequest(request('/api/v1/auth/sign-in', payload), app, state.persist);
    expect(failed.status).toBe(401);
    expect(failed.headers.get('location')).toBeNull();
    expect(state.persist).not.toHaveBeenCalled();
    const saved = await handleSignInRequest(
      request('/api/v1/auth/sign-in', { ...payload, password: 'password123' }),
      app,
      state.persist,
    );
    expect(saved.headers.get('location')).toBe(projectPath);
  });

  it.each([projectPath, creationPath])(
    'preserves %s through Clerk sign-in and username setup',
    async (destination) => {
      const app = await createTestApp();
      const first = await handleClerkExchange(
        request('/api/v1/auth/clerk/exchange', { token: 'fixture', next: destination }),
        app,
        state.persist,
        { gateway },
      );
      expect((await first.json()).redirectTo).toBe(
        `/auth/onboarding?next=${encodeURIComponent(destination)}`,
      );
      state.token = decodeURIComponent(
        first.headers.get('set-cookie')!.match(/mp_session=([^;]+)/)![1]!,
      );
      const ready = await handleUsernameClaim(
        request('/api/v1/auth/onboarding', { username: 'project_return', next: destination }),
        app,
        state.persist,
      );
      expect(await ready.json()).toMatchObject({ status: 'ready', redirectTo: destination });
      expect((await app.sessionUser(state.token))?.usernameClaimedAt).not.toBeNull();
      expect(await countRows('project_members')).toBe(0);
    },
  );

  it.each([
    'https://other.test/projects/neon',
    '//other.test',
    '/\\other.test',
    '/projects/../app',
    '/projects/%2e%2e/app',
    '/projects/neon?next=//other.test',
    '/projects/neon#target',
    '/p/neon/channels/chn_root',
    '/p/neon/threads/msg_root',
    '/api/v1/auth/sign-out',
    '/app/settings/profile',
    `/projects/${'a'.repeat(601)}`,
  ])('rejects an unrelated or malformed return %s', (destination) => {
    expect(authReturnEntry('/auth/sign-in', destination)).toBe('/auth/sign-in');
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, destination)).toBe('/app');
  });
});
