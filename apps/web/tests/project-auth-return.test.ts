import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MultiplayerApp,
  seedApp,
  type SupabaseAuthClient,
  type SupabaseVerifiedIdentity,
} from '@multiplayer/server';
import PublicProjectPage from '../app/projects/[projectSlug]/page';
import SignInPage from '../app/auth/sign-in/page';
import SignUpPage from '../app/auth/sign-up/page';
import { AuthSignInForm } from '../components/tanduna/AuthSignInForm';
import { AuthSignUpForm } from '../components/tanduna/AuthSignUpForm';
import { StartCampaign } from '../components/tanduna/StartCampaign';
import {
  afterAuthDestination,
  authReturnEntry,
  conversationReturnCookie,
} from '../lib/auth-return';
import { handleSignInRequest } from '../lib/sign-in';
import {
  handleSupabaseCallback,
  handleSupabaseOnboarding,
  handleSupabasePasswordSignIn,
  supabaseGitHubAuthorizeResponse,
} from '../lib/supabase-auth-handlers';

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
const threadPath = '/p/neon-colony/threads/msg_root';
const replyPath = '/p/neon-colony/threads/msg_root?reply=msg_saved';
const env = {
  AUTH_MODE: 'supabase',
  NEXT_PUBLIC_APP_URL: 'https://app.test',
  NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fixture-public-key',
};
const identity: SupabaseVerifiedIdentity = {
  subject: 'da7e3a70-3ba4-457e-984e-ec3da1a04b50',
  email: 'project-return@local.test',
  displayName: 'Project return',
  source: 'github',
  verifiedAt: Date.now(),
};

function request(path: string, data: Record<string, string>, cookie?: string) {
  return new Request(`https://app.test${path}`, {
    method: 'POST',
    headers: {
      origin: 'https://app.test',
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(data),
  });
}

function client(): SupabaseAuthClient {
  return {
    signUp: vi.fn(),
    signInWithPassword: vi.fn(async () => ({
      accessToken: 'fixture-access',
      refreshToken: 'fixture-refresh',
      identity,
    })),
    requestPasswordRecovery: vi.fn(),
    updatePassword: vi.fn(),
    verifyAccessToken: vi.fn(async () => identity),
    githubAuthorizeUrl: vi.fn(
      () => 'https://fixture.supabase.co/auth/v1/authorize?provider=github',
    ),
  };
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
    const app = await seedApp();
    state.app = app;
    const memberships = structuredClone(app.db.projectMembers);
    const html = renderToStaticMarkup(
      await PublicProjectPage({ params: Promise.resolve({ projectSlug: 'neon-colony' }) }),
    );
    expect(html).toContain(`href="/auth/sign-in?next=${encodeURIComponent(projectPath)}"`);
    expect(app.db.projectMembers).toEqual(memberships);
  });

  it('keeps the campaign creation destination in the anonymous creator CTA', () => {
    const html = renderToStaticMarkup(createElement(StartCampaign, { viewer: null }));
    expect(html).toContain(`href="/auth/sign-up?next=${encodeURIComponent(creationPath)}"`);
  });

  it.each([projectPath, creationPath, threadPath, replyPath])(
    'keeps %s in password, signup and provider entry forms',
    async (destination) => {
      vi.stubEnv('AUTH_MODE', 'supabase');
      for (const html of [
        renderToStaticMarkup(
          createElement(AuthSignInForm, {
            mode: 'supabase',
            demoAccounts: null,
            nextPath: destination,
          }),
        ),
        renderToStaticMarkup(createElement(AuthSignUpForm, { nextPath: destination })),
      ]) {
        expect(html).toContain(`name="next" value="${destination}"`);
        expect(html).toContain(`/api/v1/auth/github?next=${encodeURIComponent(destination)}`);
      }
      const signIn = renderToStaticMarkup(
        await SignInPage({ searchParams: Promise.resolve({ next: destination }) }),
      );
      const signUp = renderToStaticMarkup(
        await SignUpPage({ searchParams: Promise.resolve({ next: destination }) }),
      );
      expect(signIn).toContain(`/auth/sign-up?next=${encodeURIComponent(destination)}`);
      expect(signUp).toContain(`/auth/sign-in?next=${encodeURIComponent(destination)}`);
      expect(signIn + signUp).not.toContain('this conversation');
    },
  );

  it.each([projectPath, creationPath, threadPath, replyPath])(
    'returns native password sign-in to %s after saving the session',
    async (destination) => {
      const app = new MultiplayerApp();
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
      expect(app.db.projectMembers).toHaveLength(0);
    },
  );

  it.each([projectPath, creationPath, threadPath, replyPath])(
    'preserves %s through provider password and username confirmation',
    async (destination) => {
      const app = new MultiplayerApp();
      const first = await handleSupabasePasswordSignIn(
        request('/api/v1/auth/sign-in', {
          email: identity.email,
          password: 'fixture',
          next: destination,
        }),
        app,
        state.persist,
        { client: client(), env },
      );
      expect((await first.json()).redirectTo).toBe(
        `/auth/onboarding?next=${encodeURIComponent(destination)}`,
      );
      state.token = decodeURIComponent(
        first.headers.get('set-cookie')!.match(/mp_session=([^;]+)/)![1]!,
      );
      const ready = await handleSupabaseOnboarding(
        request('/api/v1/auth/onboarding', { username: 'project_return', next: destination }),
        app,
        state.persist,
      );
      expect(await ready.json()).toMatchObject({ status: 'ready', redirectTo: destination });
      expect((await app.sessionUser(state.token))?.usernameClaimedAt).not.toBeNull();
      expect(app.db.projectMembers).toHaveLength(0);
    },
  );

  it('retains the project in the path-only OAuth cookie and consumes it only after account confirmation', async () => {
    const auth = client();
    const app = new MultiplayerApp();
    const start = supabaseGitHubAuthorizeResponse({ client: auth, env }, projectPath);
    expect(auth.githubAuthorizeUrl).toHaveBeenCalledWith('https://app.test/auth/callback');
    const cookie = start.headers.get('set-cookie')!.split(';')[0]!;
    expect(conversationReturnCookie(cookie)).toBe(projectPath);
    const preview = await handleSupabaseCallback(
      request('/api/v1/auth/callback', { accessToken: 'fixture-access' }, cookie),
      app,
      state.persist,
      { client: auth, env },
    );
    expect(await preview.json()).toMatchObject({ status: 'account_confirmation_required' });
    expect(preview.headers.get('set-cookie')).toBeNull();
    const confirmed = await handleSupabaseCallback(
      request(
        '/api/v1/auth/callback',
        { accessToken: 'fixture-access', confirmAccount: 'true' },
        cookie,
      ),
      app,
      state.persist,
      { client: auth, env },
    );
    expect((await confirmed.json()).redirectTo).toBe(
      `/auth/onboarding?next=${encodeURIComponent(projectPath)}`,
    );
    expect(confirmed.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it.each([
    'https://other.test/projects/neon',
    '//other.test',
    '/\\other.test',
    '/projects/../app',
    '/projects/%2e%2e/app',
    '/projects/neon?next=//other.test',
    '/projects/neon#target',
    '/p/neon/threads/msg_root?next=//other.test',
    '/p/neon/threads/../app',
    '/p/neon/threads/msg_root/extra',
    '/api/v1/auth/sign-out',
    '/app/settings/profile',
    `/projects/${'a'.repeat(601)}`,
  ])('rejects an unrelated or malformed return %s', (destination) => {
    expect(authReturnEntry('/auth/sign-in', destination)).toBe('/auth/sign-in');
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, destination)).toBe('/app');
  });
});
