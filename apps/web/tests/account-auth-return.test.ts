import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileSettingsPage from '../app/me/settings/page';
import ReviewPage from '../app/review/page';
import SignInPage from '../app/auth/sign-in/page';
import SignUpPage from '../app/auth/sign-up/page';
import { readProfileAction, saveProfileAction } from '../app/me/settings/actions';
import { afterAuthDestination, authReturnEntry, authReturnPath } from '../lib/auth-return';
import { handleSignInRequest } from '../lib/sign-in';
import { handleUsernameClaim } from '../lib/auth-http';
import { handleClerkExchange, type ClerkGateway } from '../lib/clerk-auth';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

const state = vi.hoisted(() => ({
  app: null as unknown,
  token: null as string | null,
  persist: vi.fn(async () => {}),
}));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: async () => state.persist(),
}));
vi.mock('../lib/session', () => ({
  SESSION_COOKIE: 'mp_session',
  readSessionToken: async () => state.token,
  sessionCookieOptions: () => ({ httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2592000, path: '/' }),
}));
vi.mock('../components/tanduna/ClerkAuthPanel', () => ({ ClerkAuthPanel: () => null }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/auth/sign-in',
  notFound: () => {
    throw new Error('Not found');
  },
  redirect: (url: string) => {
    throw new Error(`Redirect to ${url}`);
  },
}));

const destinations = ['/me/settings', '/review'] as const;
const entry = (path: string, destination: string) => `${path}?next=${encodeURIComponent(destination)}`;
const clerkId = 'user_2AccountReturn000000000000';
const gateway: ClerkGateway = {
  verifySessionToken: async () => ({ userId: clerkId, sessionId: 'sess_account' }),
  getUser: async () => ({
    id: clerkId,
    primary_email_address_id: 'idn',
    email_addresses: [
      { id: 'idn', email_address: 'account-return@local.test', verification: { status: 'verified' } },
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

const sessionToken = (response: Response) =>
  decodeURIComponent(response.headers.get('set-cookie')!.match(/mp_session=([^;]+)/)![1]!);

describe('profile settings and review through sign-in, sign-up and onboarding', () => {
  beforeEach(async () => {
    vi.stubGlobal('React', React);
    state.token = null;
    state.app = await createTestApp();
    state.persist.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(destinations)('accepts %s as an exact return and carries it into each entry', (destination) => {
    expect(authReturnPath(destination)).toBe(destination);
    expect(authReturnEntry('/auth/sign-in', destination)).toBe(entry('/auth/sign-in', destination));
    expect(authReturnEntry('/auth/sign-up', destination)).toBe(entry('/auth/sign-up', destination));
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, destination)).toBe(destination);
    expect(afterAuthDestination({ usernameClaimedAt: null }, destination)).toBe(
      entry('/auth/onboarding', destination),
    );
  });

  it('sends a signed-out visitor from profile settings to sign-in with the way back', async () => {
    await expect(ProfileSettingsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      `Redirect to ${entry('/auth/sign-in', '/me/settings')}`,
    );
  });

  it('sends an ended session back to profile settings from a save or a reload', async () => {
    const expected = `Redirect to ${entry('/auth/sign-in', '/me/settings')}`;
    await expect(saveProfileAction({ status: 'idle' } as never, new FormData())).rejects.toThrow(expected);
    await expect(readProfileAction()).rejects.toThrow(expected);
  });

  it('offers a signed-out visitor on Review a sign-in that returns to Review', async () => {
    const html = renderToStaticMarkup(await ReviewPage());
    expect(html).toContain('Sign in to review');
    expect(html).toMatch(
      new RegExp(`<a[^>]*href="${entry('/auth/sign-in', '/review').replace('?', '\\?')}"[^>]*>\\s*Sign in\\s*</a>`),
    );
  });

  it('keeps Review as the return on every account link the signed-out page renders', async () => {
    const html = renderToStaticMarkup(await ReviewPage());
    // Every address into sign-in or sign-up, wherever it sits: header, menu, body or footer.
    const accountLinks = [...html.matchAll(/href="(\/auth\/[^"]*)"/g)].map((match) => match[1]);
    expect(accountLinks).toEqual([entry('/auth/sign-in', '/review'), entry('/auth/sign-up', '/review')]);
    expect(html).toMatch(
      new RegExp(`<a[^>]*href="${entry('/auth/sign-up', '/review').replace('?', '\\?')}"[^>]*>\\s*Create account\\s*</a>`),
    );
    // The way out for a visitor who only wants to read stays.
    expect(html).toMatch(/<a[^>]*href="\/projects"[^>]*>\s*Explore projects\s*<\/a>/);
    expect(html).toMatch(/<a[^>]*href="\/docs"[^>]*>Read the docs<\/a>/);
  });

  it.each(destinations)('keeps %s in the sign-in form and on the way over from sign-up', async (destination) => {
    const signIn = renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve({ next: destination }) }));
    const signUp = renderToStaticMarkup(await SignUpPage({ searchParams: Promise.resolve({ next: destination }) }));
    expect(signIn).toContain(`name="next" value="${destination}"`);
    expect(signIn).toMatch(/<a[^>]*href="\/auth\/sign-in"[^>]*>Continue without returning<\/a>/);
    // A protected page cannot be read signed out, so there is nothing to go back to.
    expect(signIn).not.toContain(`href="${destination}"`);
    expect(signUp).toContain(entry('/auth/sign-in', destination));
  });

  it('names the destination on the hosted sign-in and sign-up screens', async () => {
    vi.stubEnv('AUTH_MODE', 'clerk');
    for (const page of [SignInPage, SignUpPage]) {
      const render = async (next: string) =>
        renderToStaticMarkup(await page({ searchParams: Promise.resolve({ next }) }));
      const settings = await render('/me/settings');
      expect(settings).toContain('Open profile settings');
      expect(settings).not.toContain('Back to the project');
      const review = await render('/review');
      expect(review).toContain('Open your review queue');
      expect(review).not.toContain('Back to the project');
    }
  });

  it.each(destinations)('returns a password sign-in to %s after saving the session', async (destination) => {
    const app = state.app as Awaited<ReturnType<typeof createTestApp>>;
    await app.createSeedUser({
      id: 'visitor',
      email: 'account-visitor@local.test',
      username: 'account_visitor',
      displayName: 'Visitor',
      password: 'password123',
    });
    const response = await handleSignInRequest(
      new Request('https://app.test/api/v1/auth/sign-in', {
        method: 'POST',
        headers: { origin: 'https://app.test' },
        body: new URLSearchParams({ email: 'account-visitor@local.test', password: 'password123', next: destination }),
      }),
      app,
      state.persist,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(destination);
    expect(await app.sessionUser(sessionToken(response))).toMatchObject({ id: 'visitor' });
  });

  it.each(destinations)('preserves %s through a new account and its username', async (destination) => {
    const app = state.app as Awaited<ReturnType<typeof createTestApp>>;
    const first = await handleClerkExchange(
      request('/api/v1/auth/clerk/exchange', { token: 'fixture', next: destination }),
      app,
      state.persist,
      { gateway },
    );
    expect((await first.json()).redirectTo).toBe(entry('/auth/onboarding', destination));
    state.token = sessionToken(first);
    const ready = await handleUsernameClaim(
      request('/api/v1/auth/onboarding', { username: 'account_return', next: destination }),
      app,
      state.persist,
    );
    expect(await ready.json()).toMatchObject({ status: 'ready', redirectTo: destination });
    expect((await app.sessionUser(state.token))?.usernameClaimedAt).not.toBeNull();
  });

  it.each([
    '/me',
    '/me/',
    '/me/inbox',
    '/me/settings/',
    '/me/settings/extra',
    '/me/settingsx',
    '/me/settings?github=linked',
    '/me/settings#github-account-title',
    '/me/../review',
    '/review/',
    '/review/extra',
    '/reviews',
    '/review?next=//other.test',
    '/review#target',
    '/Review',
    '/projects/neon/review',
    '//other.test/review',
    'https://other.test/me/settings',
  ])('still rejects the near miss %s', (destination) => {
    expect(authReturnPath(destination)).toBeNull();
    expect(authReturnEntry('/auth/sign-in', destination)).toBe('/auth/sign-in');
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, destination)).toBe('/me');
  });

  it('keeps a selected quest as the return, unchanged', () => {
    const quest = '/projects/neon-colony/quests/tsk_selected';
    expect(authReturnEntry('/auth/sign-up', quest)).toBe(entry('/auth/sign-up', quest));
    expect(afterAuthDestination({ usernameClaimedAt: null }, quest)).toBe(entry('/auth/onboarding', quest));
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, quest)).toBe(quest);
  });
});
