import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import {
  OAUTH_CLAIM_LEASE_MS,
  OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS,
  OAUTH_STATE_TTL_MS,
} from '../src/auth/constants.js';
import type { OutgoingEmail } from '../src/auth/providers.js';
import { emptyDatabase } from '../src/models.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

function capturingAdapters() {
  const delivered: OutgoingEmail[] = [];
  const adapters = defaultAdapters();
  return {
    delivered,
    adapters: {
      ...adapters,
      auth: {
        ...adapters.auth,
        email: {
          mode: 'mock' as const,
          async deliver(email: OutgoingEmail) {
            delivered.push(email);
          },
        },
      },
    },
  };
}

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

  it('links a GitHub identity onto an existing user whose email is proven', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const local = await app.createLocalUser({
      email: 'casey@users.github.mock.invalid',
      username: 'casey',
      displayName: 'Casey',
      password: 'password123',
    });
    // Registration asserts an address; it does not prove control of it. The
    // account becomes linkable only once the owner redeems a link sent there.
    await app.beginMagicLink({ email: 'casey@users.github.mock.invalid' });
    await app.completeMagicLink({ token: delivered.at(-1)!.body.split('token=')[1]! });

    const started = await app.beginGitHubOAuth({});
    const completed = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:casey',
    });
    expect(completed.isNewUser).toBe(false);
    expect(completed.user.id).toBe(local.id);
  });

  it('refuses to link a GitHub identity onto an unproven address', async () => {
    const app = await createTestApp();
    // The squat: anyone may register any address, so treating a bare address
    // match as proof of ownership handed the first writer every later provider
    // sign-in for that mailbox.
    const squatter = await app.createLocalUser({
      email: 'casey@users.github.mock.invalid',
      username: 'squatter',
      displayName: 'Squatter',
      password: 'password123',
    });
    const started = await app.beginGitHubOAuth({});
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'mock-code:casey' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Not found' });
    // Fail closed: the squatter's own credentials still work, and no session was
    // minted for the provider identity.
    const squatterSession = await app.signIn('casey@users.github.mock.invalid', 'password123');
    expect((await app.sessionUser(squatterSession.token))?.id).toBe(squatter.id);
  });

  it('rejects unknown, expired, and replayed state with the same NOT_FOUND', async () => {
    const app = await createTestApp();
    await expect(
      app.completeGitHubOAuth({ state: 'oas_missing', code: 'mock-code:x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const started = await app.beginGitHubOAuth({});
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE oauth_states SET expires_at = 0');
    } else {
      vi.setSystemTime(new Date(Date.now() + OAUTH_STATE_TTL_MS + 1));
    }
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

  it('releases a provider failure so the same state can retry', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'not-a-mock-code' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    const retried = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:retry',
    });
    expect(retried.user.email).toBe('retry@users.github.mock.invalid');

    await expect(app.adapters.auth.github.exchangeCode({
      code: 'mock-code:x',
      redirectUri: 'http://localhost:3000/auth/callback',
      codeVerifier: '',
      signal: new AbortController().signal,
    })).rejects.toBeInstanceOf(DomainError);
  });

  it('leases provider exchange so concurrent callbacks exchange at most once', async () => {
    const adapters = defaultAdapters();
    let exchanges = 0;
    let releaseExchange!: () => void;
    const exchangeGate = new Promise<void>((resolve) => {
      releaseExchange = resolve;
    });
    const app = await createTestApp({
      adapters: {
        ...adapters,
        auth: {
          ...adapters.auth,
          github: {
            ...adapters.auth.github,
            async exchangeCode(input) {
              exchanges += 1;
              await exchangeGate;
              return adapters.auth.github.exchangeCode(input);
            },
          },
        },
      },
    });
    const started = await app.beginGitHubOAuth({});
    const first = app.completeGitHubOAuth({ state: started.state, code: 'mock-code:parallel' });
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'mock-code:parallel' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    releaseExchange();
    await expect(first).resolves.toMatchObject({ user: { email: 'parallel@users.github.mock.invalid' } });
    expect(exchanges).toBe(1);
  });

  it('aborts provider exchange before the claim lease can become stale', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const adapters = defaultAdapters();
    let attempts = 0;
    let firstAborted = false;
    let lateSuccesses = 0;
    const app = new MultiplayerApp(emptyDatabase(), {
      ...adapters,
      auth: {
        ...adapters.auth,
        github: {
          ...adapters.auth.github,
          async exchangeCode(input) {
            attempts += 1;
            if (attempts > 1) return adapters.auth.github.exchangeCode(input);
            return new Promise((resolve, reject) => {
              const lateSuccess = setTimeout(() => {
                lateSuccesses += 1;
                resolve({
                  provider: 'github',
                  providerUserId: 'gh-too-late',
                  login: 'toolate',
                  email: 'toolate@example.com',
                  displayName: 'Too Late',
                });
              }, OAUTH_CLAIM_LEASE_MS + 1);
              input.signal.addEventListener(
                'abort',
                () => {
                  firstAborted = true;
                  clearTimeout(lateSuccess);
                  reject(new DomainError('UNAUTHORIZED', 'Unauthorized'));
                },
                { once: true },
              );
            });
          },
        },
      },
    });
    expect(OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS).toBeLessThanOrEqual(
      OAUTH_CLAIM_LEASE_MS - 5_000,
    );
    const started = await app.beginGitHubOAuth({});
    const first = app.completeGitHubOAuth({ state: started.state, code: 'first-code' });
    const rejected = expect(first).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await vi.advanceTimersByTimeAsync(OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS);
    await rejected;
    expect(firstAborted).toBe(true);
    expect(app.db.oauthStates.at(-1)).toMatchObject({
      claimHash: null,
      claimExpiresAt: null,
      stagedAt: null,
    });

    await vi.advanceTimersByTimeAsync(OAUTH_CLAIM_LEASE_MS);
    expect(lateSuccesses).toBe(0);
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'mock-code:deadline-retry' }),
    ).resolves.toMatchObject({ user: { email: 'deadline-retry@users.github.mock.invalid' } });
    expect(attempts).toBe(2);
  });

  it('reuses staged identity after a local finalization failure without exchanging again', async () => {
    const adapters = defaultAdapters();
    let exchanges = 0;
    const app = new MultiplayerApp(emptyDatabase(), {
        ...adapters,
        auth: {
          ...adapters.auth,
          github: {
            ...adapters.auth.github,
            async exchangeCode(input) {
              exchanges += 1;
              return adapters.auth.github.exchangeCode(input);
            },
          },
        },
    });
    const local = await app.createLocalUser({
      email: 'staged@users.github.mock.invalid',
      username: 'stagedlocal',
      displayName: 'Staged',
      password: 'password123',
    });
    const started = await app.beginGitHubOAuth({});
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'mock-code:staged' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const durableState = app.db.oauthStates.at(-1)!;
    expect(durableState).toMatchObject({
      consumedAt: null,
      codeVerifier: null,
      claimHash: null,
      stagedProviderUserId: 'gh-mock-staged',
      stagedLogin: 'staged',
      stagedEmail: 'staged@users.github.mock.invalid',
    });
    app.db.users.find((user) => user.id === local.id)!.emailVerifiedAt = Date.now();
    const completed = await app.completeGitHubOAuth({ state: started.state, code: 'ignored' });
    expect(completed.user.id).toBe(local.id);
    expect(exchanges).toBe(1);
    expect(app.db.sessions).toHaveLength(1);
  });

  it('refuses a live claim and permits stale-claim takeover', async () => {
    const app = new MultiplayerApp(emptyDatabase());
    const live = await app.beginGitHubOAuth({});
    const liveRow = app.db.oauthStates.at(-1)!;
    liveRow.claimHash = 'a'.repeat(64);
    liveRow.claimExpiresAt = Date.now() + OAUTH_CLAIM_LEASE_MS;
    await expect(
      app.completeGitHubOAuth({ state: live.state, code: 'mock-code:liveclaim' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    liveRow.claimExpiresAt = Date.now() - 1;
    await expect(
      app.completeGitHubOAuth({ state: live.state, code: 'mock-code:staleclaim' }),
    ).resolves.toMatchObject({ user: { email: 'staleclaim@users.github.mock.invalid' } });
  });

  it('canonicalizes provider identity before it crosses the durable boundary', async () => {
    const adapters = defaultAdapters();
    const app = new MultiplayerApp(emptyDatabase(), {
      ...adapters,
      auth: {
        ...adapters.auth,
        github: {
          ...adapters.auth.github,
          async exchangeCode() {
            return {
              provider: 'github',
              providerUserId: '  4242  ',
              login: '  octocat  ',
              email: '  OCTO@Example.com  ',
              displayName: '   ',
            };
          },
        },
      },
    });
    const started = await app.beginGitHubOAuth({});
    const completed = await app.completeGitHubOAuth({ state: started.state, code: 'ignored' });
    expect(completed.user).toMatchObject({
      email: 'octo@example.com',
      displayName: 'octocat',
    });
    expect(app.db.oauthIdentities[0]).toMatchObject({
      providerUserId: '4242',
      login: 'octocat',
    });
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
    // Synthetic namespace, unguessable body: see placeholderEmailFor.
    expect(completed.user.email).toMatch(/^gh-[0-9a-f]{32}@placeholder\.invalid$/);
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
