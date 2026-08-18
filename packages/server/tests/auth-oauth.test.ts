import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { OAUTH_STATE_TTL_MS } from '../src/auth/constants.js';
import { createTestApp } from './helpers/test-app.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('GitHub OAuth', () => {
  it('creates an unclaimed user and a working session on the happy path', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({ redirectTo: '/ok' });
    expect(started.state.startsWith('oas_')).toBe(true);
    expect(started.authorizeUrl.startsWith('https://github.mock.invalid/login/oauth/authorize')).toBe(
      true,
    );
    expect(started.authorizeUrl).toContain(`state=${started.state}`);

    const completed = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:newbie',
    });
    expect(completed.isNewUser).toBe(true);
    expect(completed.redirectTo).toBe('/ok');
    expect(completed.user.username.startsWith('pending-')).toBe(true);
    expect(completed.user.usernameClaimedAt).toBeNull();
    expect(completed.token).toBeTruthy();
    expect(completed.refreshToken).toBeTruthy();
    expect(await app.sessionUser(completed.token)).toMatchObject({ id: completed.user.id });
  });

  it('signs in an existing identity without creating a second user', async () => {
    const app = await createTestApp();
    const firstStart = await app.beginGitHubOAuth({});
    const first = await app.completeGitHubOAuth({
      state: firstStart.state,
      code: 'mock-code:repeat',
    });
    const secondStart = await app.beginGitHubOAuth({});
    const second = await app.completeGitHubOAuth({
      state: secondStart.state,
      code: 'mock-code:repeat',
    });
    expect(second.isNewUser).toBe(false);
    expect(second.user.id).toBe(first.user.id);
    expect(await app.sessionUser(second.token)).toMatchObject({ id: first.user.id });
  });

  it('links a GitHub identity onto an existing user by verified email', async () => {
    const app = await createTestApp();
    const local = await app.createLocalUser({
      email: 'casey@users.github.mock.invalid',
      username: 'casey',
      displayName: 'Casey',
      password: 'password123',
    });
    const started = await app.beginGitHubOAuth({});
    const completed = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:casey',
    });
    expect(completed.isNewUser).toBe(false);
    expect(completed.user.id).toBe(local.id);
  });

  it('rejects unknown, expired, and replayed state with the same NOT_FOUND', async () => {
    const app = await createTestApp();
    await expect(
      app.completeGitHubOAuth({ state: 'oas_missing', code: 'mock-code:x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const started = await app.beginGitHubOAuth({});
    vi.setSystemTime(new Date(Date.now() + OAUTH_STATE_TTL_MS + 1));
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'mock-code:late' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.useRealTimers();

    const replay = await app.beginGitHubOAuth({});
    await app.completeGitHubOAuth({ state: replay.state, code: 'mock-code:once' });
    await expect(
      app.completeGitHubOAuth({ state: replay.state, code: 'mock-code:once' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('rejects a bad code and an empty verifier', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'not-a-mock-code' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    await expect(app.adapters.auth.github.exchangeCode({
      code: 'mock-code:x',
      redirectUri: 'http://localhost:3000/auth/callback',
      codeVerifier: '',
    })).rejects.toBeInstanceOf(DomainError);
  });

  it('marks reauth on the existing session and does not mint a new one', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    const signedIn = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:reauther',
    });
    const before = (await app.listSessions(signedIn.token)).length;
    const reauthStart = await app.beginGitHubOAuth({ reauthSessionToken: signedIn.token });
    const reauthed = await app.completeGitHubOAuth({
      state: reauthStart.state,
      code: 'mock-code:reauther',
    });
    expect(reauthed.token).toBe('');
    expect(reauthed.refreshToken).toBe('');
    expect(reauthed.isNewUser).toBe(false);
    expect(reauthed.user.id).toBe(signedIn.user.id);
    expect((await app.listSessions(signedIn.token)).length).toBe(before);
    await app.requireRecentReauth(signedIn.token);
  });

  it('creates a placeholder-email user when GitHub exposes no verified email', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    const completed = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:ghosty:noemail',
    });
    expect(completed.isNewUser).toBe(true);
    expect(completed.user.email).toBe('gh-gh-mock-ghosty@placeholder.invalid');
    expect(completed.user.username.startsWith('pending-')).toBe(true);
    expect(await app.sessionUser(completed.token)).toMatchObject({ id: completed.user.id });

    // A second completion for the same provider identity must resolve to the
    // same user via the persisted identity link, not the placeholder email.
    const again = await app.beginGitHubOAuth({});
    const returned = await app.completeGitHubOAuth({
      state: again.state,
      code: 'mock-code:ghosty:noemail',
    });
    expect(returned.isNewUser).toBe(false);
    expect(returned.user.id).toBe(completed.user.id);
  });

  it('does not create a user when a foreign identity completes a reauth flow', async () => {
    const app = await createTestApp();
    const start = await app.beginGitHubOAuth({});
    const signedIn = await app.completeGitHubOAuth({
      state: start.state,
      code: 'mock-code:resident',
    });
    const reauthStart = await app.beginGitHubOAuth({ reauthSessionToken: signedIn.token });
    await expect(
      app.completeGitHubOAuth({ state: reauthStart.state, code: 'mock-code:stranger' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // A later sign-in with the same identity is still a brand-new user, which
    // proves the failed reauth created neither a user nor an identity link.
    const freshStart = await app.beginGitHubOAuth({});
    const fresh = await app.completeGitHubOAuth({
      state: freshStart.state,
      code: 'mock-code:stranger',
    });
    expect(fresh.isNewUser).toBe(true);
  });

  it('fails reauth generically for a stale or foreign session', async () => {
    const app = await createTestApp();
    const firstStart = await app.beginGitHubOAuth({});
    const first = await app.completeGitHubOAuth({
      state: firstStart.state,
      code: 'mock-code:alpha',
    });
    const reauthStart = await app.beginGitHubOAuth({ reauthSessionToken: first.token });
    await app.signOut(first.token);
    await expect(
      app.completeGitHubOAuth({ state: reauthStart.state, code: 'mock-code:alpha' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const secondStart = await app.beginGitHubOAuth({});
    const second = await app.completeGitHubOAuth({
      state: secondStart.state,
      code: 'mock-code:beta',
    });
    const foreign = await app.beginGitHubOAuth({ reauthSessionToken: second.token });
    await expect(
      app.completeGitHubOAuth({ state: foreign.state, code: 'mock-code:alpha' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
