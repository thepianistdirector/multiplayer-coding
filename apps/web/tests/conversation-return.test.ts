import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type User } from '@multiplayer/server';
import SignInPage from '../app/auth/sign-in/page';
import SignUpPage from '../app/auth/sign-up/page';
import { afterAuthDestination, authReturnEntry, conversationReturnPath } from '../lib/auth-return';
import { handleSignInRequest } from '../lib/sign-in';
import { handleUsernameClaim } from '../lib/auth-http';
import { handleClerkExchange, type ClerkGateway } from '../lib/clerk-auth';
import ChannelPage from '../app/p/[projectSlug]/channels/[channelId]/page';
import { joinConversationAction } from '../app/p/[projectSlug]/channels/[channelId]/actions';

const state = vi.hoisted(() => ({ token: null as string | null, app: null as unknown, actor: null as unknown, persist: vi.fn(async () => {}), refresh: vi.fn() }));
vi.mock('../lib/session', () => ({ SESSION_COOKIE: 'mp_session', readSessionToken: async () => state.token, sessionCookieOptions: () => ({ httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2592000, path: '/' }) }));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor, requireActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app, saveApp: async () => state.persist() }));
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => state.refresh(path) }));
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw Object.assign(new Error(path), { digest: 'NEXT_REDIRECT' }); } }));
const channelPath = '/p/return-fixture/channels/chn_fixture';
const clerkId = 'user_2ReturnFixture0000000000';
const gateway: ClerkGateway = {
  verifySessionToken: async () => ({ userId: clerkId, sessionId: 'sess_return' }),
  getUser: async () => ({ id: clerkId, primary_email_address_id: 'idn', email_addresses: [{ id: 'idn', email_address: 'return-clerk@local.test', verification: { status: 'verified' } }] }),
};
function request(path: string, data: Record<string, string>) {
  return new Request(`https://app.test${path}`, { method: 'POST', headers: { origin: 'https://app.test', 'content-type': 'application/json' }, body: JSON.stringify(data) });
}
function responseToken(response: Response): string {
  return decodeURIComponent(response.headers.get('set-cookie')!.match(/mp_session=([^;]+)/)![1]!);
}

describe('ordinary conversation return destination', () => {
  beforeEach(() => { vi.stubGlobal('React', React); state.token = null; state.actor = null; state.app = null; state.persist.mockClear(); state.refresh.mockClear(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('keeps the conversation in the sign-in form and on the way over from sign-up, with a way out', async () => {
    const signIn = renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve({ next: channelPath }) }));
    expect(signIn).toContain(`name="next" value="${channelPath}"`);
    expect(signIn).toMatch(/<a[^>]*href="\/auth\/sign-in"[^>]*>Continue without returning<\/a>/);
    const signUp = renderToStaticMarkup(await SignUpPage({ searchParams: Promise.resolve({ next: channelPath }) }));
    expect(signUp).toContain(authReturnEntry('/auth/sign-in', channelPath));
  });

  it('keeps the narrow internal channel path and username priority, with ordinary fallbacks', () => {
    expect(conversationReturnPath(channelPath)).toBe(channelPath);
    for (const other of ['https://other.test/channel', '//other.test', '/app', '/p/return-fixture/channels/../tasks']) expect(conversationReturnPath(other)).toBeNull();
    expect(afterAuthDestination({ usernameClaimedAt: null }, channelPath)).toBe(authReturnEntry('/auth/onboarding', channelPath));
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, channelPath)).toBe(channelPath);
    expect(afterAuthDestination({ usernameClaimedAt: 1 }, null)).toBe('/app');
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

  it('takes a Clerk newcomer through the saved username before returning', async () => {
    const app = new MultiplayerApp();
    const first = await handleClerkExchange(request('/api/v1/auth/clerk/exchange', { token: 'fixture', next: channelPath }), app, state.persist, { gateway });
    expect((await first.json()).redirectTo).toBe(authReturnEntry('/auth/onboarding', channelPath));
    state.token = responseToken(first);
    const ready = await handleUsernameClaim(request('/api/v1/auth/onboarding', { username: 'return_clerk', next: channelPath }), app, state.persist);
    expect(await ready.json()).toMatchObject({ status: 'ready', redirectTo: channelPath, user: { username: 'return_clerk' } });
    expect((await app.sessionUser(state.token))?.usernameClaimedAt).not.toBeNull();
    expect(app.db.projectMembers).toHaveLength(0);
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
    expect(html).toContain('can read this conversation but not post.');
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
