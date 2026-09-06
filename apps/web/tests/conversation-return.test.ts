import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { MultiplayerApp, type SupabaseAuthClient, type SupabaseVerifiedIdentity, type User } from '@multiplayer/server';
import { cancelConversationReturn } from '../app/auth/sign-in/actions';
import SignInPage from '../app/auth/sign-in/page';
import { afterAuthDestination, authReturnEntry, CONVERSATION_RETURN_COOKIE, conversationReturnCookie, conversationReturnPath } from '../lib/auth-return';
import { handleSignInRequest } from '../lib/sign-in';
import { handleSupabaseCallback, handleSupabaseSignUp, handleSupabaseOnboarding, handleSupabasePasswordSignIn, supabaseGitHubAuthorizeResponse } from '../lib/supabase-auth-handlers';
import { AuthSignUpForm } from '../components/tanduna/AuthSignUpForm';
import { AuthSignInForm } from '../components/tanduna/AuthSignInForm';
import ChannelPage from '../app/p/[projectSlug]/channels/[channelId]/page';
import { joinConversationAction } from '../app/p/[projectSlug]/channels/[channelId]/actions';

const state = vi.hoisted(() => ({ token: null as string | null, app: null as unknown, actor: null as unknown, persist: vi.fn(async () => {}), refresh: vi.fn(), setCookie: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: state.setCookie }) }));
vi.mock('../lib/session', () => ({ SESSION_COOKIE: 'mp_session', readSessionToken: async () => state.token, sessionCookieOptions: () => ({ httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2592000, path: '/' }) }));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor, requireActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app, saveApp: async () => state.persist() }));
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => state.refresh(path) }));
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw Object.assign(new Error(path), { digest: 'NEXT_REDIRECT' }); } }));
const channelPath = '/p/return-fixture/channels/chn_fixture';
const env = { AUTH_MODE: 'supabase', NEXT_PUBLIC_APP_URL: 'https://app.test', NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fixture-public-key' };
const identity: SupabaseVerifiedIdentity = { subject: '78145e5b-9ca2-41d9-bef9-3029eb05a539', email: 'return-provider@local.test', displayName: 'Return fixture', source: 'github', verifiedAt: Date.now() };
function client(): SupabaseAuthClient {
  return {
    signUp: vi.fn(), signInWithPassword: vi.fn(async () => ({ accessToken: 'fixture-access', refreshToken: 'fixture-refresh', identity })),
    requestPasswordRecovery: vi.fn(), updatePassword: vi.fn(), verifyAccessToken: vi.fn(async () => identity),
    githubAuthorizeUrl: vi.fn(() => 'https://fixture.supabase.co/auth/v1/authorize?provider=github'),
  };
}
function request(path: string, data: Record<string, string>, cookie?: string) {
  return new Request(`https://app.test${path}`, { method: 'POST', headers: { origin: 'https://app.test', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(data) });
}
function responseToken(response: Response): string {
  return decodeURIComponent(response.headers.get('set-cookie')!.match(/mp_session=([^;]+)/)![1]!);
}

describe('ordinary conversation return destination', () => {
  beforeEach(() => { vi.stubGlobal('React', React); state.token = null; state.actor = null; state.app = null; state.persist.mockClear(); state.refresh.mockClear(); state.setCookie.mockClear(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('preserves the conversation on every signup link on the complete sign-in page', async () => {
    vi.stubEnv('AUTH_MODE', 'supabase');
    const html = renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve({ next: channelPath }) }));
    const links = [...html.matchAll(/href="(\/auth\/sign-up[^"]*)"/g)].map((match) => match[1]);
    expect(links).toEqual([authReturnEntry('/auth/sign-up', channelPath), authReturnEntry('/auth/sign-up', channelPath)]);
  });

  it('keeps the narrow internal channel path and username priority, with ordinary fallbacks', () => {
    expect(conversationReturnPath(channelPath)).toBe(channelPath);
    for (const other of ['https://other.test/channel', '//other.test', '/app', '/p/return-fixture/channels/../tasks']) expect(conversationReturnPath(other)).toBeNull();
    expect(afterAuthDestination({ usernameClaimedAt: null }, channelPath)).toBe(authReturnEntry('/auth/onboarding', channelPath));
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, channelPath)).toBe(channelPath);
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, null)).toBe('/app');
  });

  it('explicit cancellation clears only the path cookie before returning to ordinary sign-in', async () => {
    await expect(cancelConversationReturn()).rejects.toThrow('/auth/sign-in');
    expect(state.setCookie).toHaveBeenCalledExactlyOnceWith(CONVERSATION_RETURN_COOKIE, '', expect.objectContaining({ maxAge: 0, path: '/' }));
  });

  it('renders native password destination and the existing GitHub start link', () => {
    const html = renderToStaticMarkup(createElement(AuthSignInForm, { mode: 'supabase', demoAccounts: null, nextPath: channelPath }));
    expect(html).toContain(`name="next" value="${channelPath}"`);
    expect(html).toContain(authReturnEntry('/api/v1/auth/github', channelPath));
    expect(html).toContain(authReturnEntry('/auth/sign-up', channelPath));
    const signUp = renderToStaticMarkup(createElement(AuthSignUpForm, { nextPath: channelPath }));
    expect(signUp).toContain(`name="next" value="${channelPath}"`);
    expect(signUp).toContain(authReturnEntry('/auth/sign-in', channelPath));
  });

  it.each(['json', 'native'])('returns a ready local password user to the same channel after persistence (%s)', async (mode) => {
    const app = new MultiplayerApp();
    await app.createSeedUser({ id: 'local', email: `return-${mode}@local.test`, username: `return_${mode}`, displayName: 'Local return', password: 'password123' });
    const payload = { email: `return-${mode}@local.test`, password: 'password123', next: channelPath };
    const req = mode === 'json' ? request('/api/v1/auth/sign-in', payload) : new Request('https://app.test/api/v1/auth/sign-in', { method: 'POST', headers: { origin: 'https://app.test' }, body: new URLSearchParams(payload) });
    const response = await handleSignInRequest(req, app, state.persist);
    expect(response.status).toBe(303); expect(response.headers.get('location')).toBe(channelPath); expect(state.persist).toHaveBeenCalledOnce();
    expect(await app.sessionUser(responseToken(response))).toMatchObject({ id: 'local' });
  });

  it('retains the destination in a failed password attempt and succeeds on an explicit retry', async () => {
    const app = new MultiplayerApp();
    await app.createSeedUser({ id: 'retry', email: 'return-retry@local.test', username: 'return_retry', displayName: 'Retry', password: 'password123' });
    const payload = { email: 'return-retry@local.test', password: 'wrong', next: channelPath };
    const failed = await handleSignInRequest(request('/api/v1/auth/sign-in', payload), app, state.persist);
    expect(failed.status).toBe(401); expect(failed.headers.get('location')).toBeNull(); expect(state.persist).not.toHaveBeenCalled(); expect(payload.next).toBe(channelPath);
    const saved = await handleSignInRequest(request('/api/v1/auth/sign-in', { ...payload, password: 'password123' }), app, state.persist);
    expect(saved.headers.get('location')).toBe(channelPath);
  });

  it('takes a provider password newcomer through the saved username before returning', async () => {
    const app = new MultiplayerApp();
    const first = await handleSupabasePasswordSignIn(request('/api/v1/auth/sign-in', { email: identity.email, password: 'fixture', next: channelPath }), app, state.persist, { client: client(), env });
    expect((await first.json()).redirectTo).toBe(authReturnEntry('/auth/onboarding', channelPath));
    state.token = responseToken(first);
    const ready = await handleSupabaseOnboarding(request('/api/v1/auth/onboarding', { username: 'return_provider', next: channelPath }), app, state.persist);
    expect(await ready.json()).toMatchObject({ status: 'ready', redirectTo: channelPath, user: { username: 'return_provider' } });
    expect((await app.sessionUser(state.token))?.usernameClaimedAt).not.toBeNull();
    expect(app.db.projectMembers).toHaveLength(0);
  });

  it('keeps pending email confirmation and explicit retry bound to the same browser destination', async () => {
    const app = new MultiplayerApp(); const auth = client();
    vi.mocked(auth.signUp).mockResolvedValue({ confirmationRequired: true, session: null });
    const payload = { email: identity.email, password: 'fixture-password', next: channelPath };
    let cookie = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const pending = await handleSupabaseSignUp(request('/api/v1/auth/sign-up', payload), app, state.persist, { client: auth, env });
      expect(pending.status).toBe(202); expect(await pending.json()).toEqual({ status: 'confirmation_required' });
      cookie = pending.headers.get('set-cookie')!.split(';')[0]!;
      expect(conversationReturnCookie(cookie)).toBe(channelPath);
      expect(pending.headers.get('set-cookie')).not.toContain('mp_session=');
    }
    expect(auth.signUp).toHaveBeenLastCalledWith({ email: identity.email, password: 'fixture-password', redirectTo: 'https://app.test/auth/callback' });
    expect(app.db.users).toHaveLength(0); expect(state.persist).not.toHaveBeenCalled();
    const preview = await handleSupabaseCallback(request('/api/v1/auth/callback', { accessToken: 'fixture-confirmation' }, cookie), app, state.persist, { client: auth, env });
    expect(await preview.json()).toEqual({ status: 'account_confirmation_required', email: identity.email });
    expect(preview.headers.get('set-cookie')).toBeNull();
    expect(app.db.users).toHaveLength(0); expect(state.persist).not.toHaveBeenCalled();
    const confirmed = await handleSupabaseCallback(request('/api/v1/auth/callback', { accessToken: 'fixture-confirmation', confirmAccount: 'true' }, cookie), app, state.persist, { client: auth, env });
    expect((await confirmed.json()).redirectTo).toBe(authReturnEntry('/auth/onboarding', channelPath));
    expect(confirmed.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('returns an immediately confirmed signup through username setup without leaving a pending return cookie', async () => {
    const auth = client(); vi.mocked(auth.signUp).mockResolvedValue({ confirmationRequired: false, session: { accessToken: 'fixture-access', refreshToken: 'fixture-refresh', identity } });
    const response = await handleSupabaseSignUp(request('/api/v1/auth/sign-up', { email: identity.email, password: 'fixture-password', next: channelPath }), new MultiplayerApp(), state.persist, { client: auth, env });
    expect(await response.json()).toMatchObject({ status: 'signed_in', redirectTo: authReturnEntry('/auth/onboarding', channelPath) });
    expect(response.headers.get('set-cookie')).toContain('mp_session='); expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(state.persist).toHaveBeenCalledOnce();
  });

  it('keeps the exact configured GitHub callback and consumes a path-only cookie after successful callback', async () => {
    const auth = client();
    const start = supabaseGitHubAuthorizeResponse({ client: auth, env }, channelPath);
    expect(auth.githubAuthorizeUrl).toHaveBeenCalledWith('https://app.test/auth/callback');
    const cookie = start.headers.get('set-cookie')!.split(';')[0]!;
    expect(conversationReturnCookie(cookie)).toBe(channelPath);
    expect(start.headers.get('set-cookie')).toContain('Max-Age=600');
    expect(start.headers.get('set-cookie')).toContain('HttpOnly');
    const app = new MultiplayerApp();
    const preview = await handleSupabaseCallback(request('/api/v1/auth/callback', { accessToken: 'fixture-access' }, cookie), app, state.persist, { client: auth, env });
    expect(await preview.json()).toEqual({ status: 'account_confirmation_required', email: identity.email });
    expect(preview.headers.get('set-cookie')).toBeNull();
    expect(app.db.users).toHaveLength(0); expect(state.persist).not.toHaveBeenCalled();
    expect(auth.verifyAccessToken).toHaveBeenCalledExactlyOnceWith('fixture-access');
    vi.mocked(auth.verifyAccessToken).mockClear();
    const complete = await handleSupabaseCallback(request('/api/v1/auth/callback', { accessToken: 'fixture-access', confirmAccount: 'true' }, cookie), app, state.persist, { client: auth, env });
    expect(await complete.json()).toMatchObject({ redirectTo: authReturnEntry('/auth/onboarding', channelPath) });
    expect(complete.headers.get('set-cookie')).toContain(`${CONVERSATION_RETURN_COOKIE}=;`);
    expect(complete.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(auth.verifyAccessToken).toHaveBeenCalledExactlyOnceWith('fixture-access');
  });

  it('does not consume a failed callback return, and an explicit ordinary GitHub start cancels it', async () => {
    const auth = client(); vi.mocked(auth.verifyAccessToken).mockRejectedValue(new DomainError('UNAUTHORIZED', 'Fixture expired link'));
    const cookie = `${CONVERSATION_RETURN_COOKIE}=${encodeURIComponent(channelPath)}`;
    const failed = await handleSupabaseCallback(request('/api/v1/auth/callback', { accessToken: 'fixture-expired' }, cookie), new MultiplayerApp(), state.persist, { client: auth, env });
    expect(failed.status).toBe(401); expect(failed.headers.get('set-cookie')).toBeNull(); expect(state.persist).not.toHaveBeenCalled();
    const cancel = supabaseGitHubAuthorizeResponse({ client: client(), env });
    expect(cancel.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('keeps an existing observer read-only without offering Join or changing membership', async () => {
    const app = new MultiplayerApp(); state.app = app;
    await app.createSeedUser({ id: 'observer_owner', email: 'observer-owner@local.test', username: 'observer_owner', displayName: 'Owner', password: 'password123' });
    const observer = await app.createSeedUser({ id: 'observer', email: 'observer-return@local.test', username: 'observer_return', displayName: 'Observer', password: 'password123' });
    const project = await app.createSeedProject('observer_owner', { name: 'Observer conversation', slug: 'observer-conversation', tagline: 'Fixture', descriptionMarkdown: 'Ordinary fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    await app.joinCommunity(observer.id, project.id);
    // Explicit pre-existing read-only membership fixture; role mutation controls are outside this UI test.
    app.db.projectMembers.find((member) => member.projectId === project.id && member.userId === observer.id)!.role = 'OBSERVER';
    const before = structuredClone(app.db.projectMembers.find((member) => member.projectId === project.id && member.userId === observer.id));
    const channel = app.db.channels.find((item) => item.projectId === project.id)!;
    state.actor = observer;
    const html = renderToStaticMarkup(await ChannelPage({ params: Promise.resolve({ projectSlug: project.slug, channelId: channel.id }) }));
    expect(html).toContain('Your role can read this conversation but cannot post.');
    expect(html).toContain('Observer');
    expect(html).not.toContain('Join and return to conversation');
    expect(html).not.toContain('name="body"');
    const join = vi.spyOn(app, 'joinCommunity');
    const data = new FormData(); data.set('slug', project.slug); data.set('channelId', channel.id);
    await expect(joinConversationAction(data)).rejects.toThrow(`/p/${project.slug}/channels/${channel.id}`);
    expect(join).not.toHaveBeenCalled(); expect(state.persist).not.toHaveBeenCalled();
    expect(app.db.projectMembers.find((member) => member.projectId === project.id && member.userId === observer.id)).toEqual(before);
  });

  it('shows the originating sign-in link and requires explicit join before the same channel composer', async () => {
    const app = new MultiplayerApp(); state.app = app;
    await app.createSeedUser({ id: 'owner', email: 'return-owner@local.test', username: 'return_owner', displayName: 'Owner', password: 'password123' });
    const user = await app.createSeedUser({ id: 'visitor', email: 'return-visitor@local.test', username: 'return_visitor', displayName: 'Visitor', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Conversation return', slug: 'return-fixture', tagline: 'Fixture', descriptionMarkdown: 'Ordinary fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    const channel = app.db.channels.find((item) => item.projectId === project.id)!;
    const destination = `/p/${project.slug}/channels/${channel.id}`;
    const params = Promise.resolve({ projectSlug: project.slug, channelId: channel.id });
    const anonymous = renderToStaticMarkup(await ChannelPage({ params }));
    expect(anonymous).toContain(authReturnEntry('/auth/sign-in', destination));
    state.actor = user;
    expect(renderToStaticMarkup(await ChannelPage({ params }))).toContain('Join and return to conversation');
    expect(app.db.projectMembers.filter((member) => member.userId === user.id)).toHaveLength(0);
    const data = new FormData(); data.set('slug', project.slug); data.set('channelId', channel.id);
    await expect(joinConversationAction(data)).rejects.toThrow(destination);
    expect(state.persist).toHaveBeenCalledOnce();
    expect(app.db.projectMembers.filter((member) => member.userId === user.id)).toHaveLength(1);
    expect(renderToStaticMarkup(await ChannelPage({ params }))).toContain('name="body"');
    state.actor = { ...user, usernameClaimedAt: null } as User;
    await expect(joinConversationAction(data)).rejects.toThrow(authReturnEntry('/auth/onboarding', destination));
    expect(state.persist).toHaveBeenCalledOnce();
  });
});
