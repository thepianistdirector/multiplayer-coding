import { defaultAdapters, type GitHubConnectionAdapter } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import {
  handleGitHubConnectionCallback,
  handleGitHubConnectionCandidates,
  handleGitHubConnectionIdentity,
  handleGitHubConnectionSelectWithResult,
  handleGitHubConnectionStart,
  handleProjectGitHubConnection,
} from '../lib/github-connection-handlers.js';
import { createSeededTestApp } from '../../../packages/server/tests/helpers/test-app.js';

const account = { id: 7, nodeId: 'U_7', login: 'octo', htmlUrl: 'https://github.com/octo' };
const repository = {
  id: 42,
  nodeId: 'R_42',
  name: 'neon-colony',
  fullName: 'octo/neon-colony',
  owner: account,
  private: false,
  htmlUrl: 'https://github.com/octo/neon-colony',
  defaultBranch: 'main',
  permissions: { maintain: true, push: true, pull: true },
};

function adapter(): GitHubConnectionAdapter {
  const userClient = {
    authorizationUrl: (state) => `https://github.test/oauth?state=${encodeURIComponent(state)}`,
    exchangeCode: vi.fn(async () => ({
      accessToken: 'ghu_route_only',
      tokenType: 'bearer',
      scope: [],
      expiresInSeconds: null,
      refreshToken: null,
      refreshTokenExpiresInSeconds: null,
    })),
    getAuthenticatedUser: vi.fn(async () => ({
      id: 7,
      nodeId: 'U_7',
      login: 'octo',
      name: null,
      avatarUrl: 'https://avatars.github.test/7',
      htmlUrl: 'https://github.com/octo',
    })),
    listInstallations: vi.fn(async () => [
      {
        id: 99,
        account,
        repositorySelection: 'selected',
        permissions: { contents: 'write' },
        targetType: 'User',
        htmlUrl: 'https://github.com/settings/installations/99',
        suspendedAt: null,
      },
    ]),
    listInstallationRepositories: vi.fn(async () => [
      { installationId: 99, installationAccount: account, repository },
    ]),
  } as Extract<GitHubConnectionAdapter, { mode: 'live' }>['userClient'];
  const appClient = {
    getRepositoryFacts: vi.fn(async () => ({
      repository,
      license: {
        key: 'agpl-3.0',
        name: 'GNU Affero General Public License v3.0',
        spdxId: 'AGPL-3.0',
        htmlUrl: 'https://github.com/octo/neon-colony/blob/main/LICENSE',
        path: 'LICENSE',
      },
    })),
  } as unknown as Extract<GitHubConnectionAdapter, { mode: 'live' }>['appClient'];
  return { mode: 'live', userClient, appClient };
}

describe('GitHub connection route handlers', () => {
  it('runs authenticated start, callback, candidate and selection requests and returns public repository facts', async () => {
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: adapter() },
    });
    const { token } = await app.signIn('bob@local.test', 'password123');
    const save = vi.fn(async () => undefined);
    const start = await handleGitHubConnectionStart(
      new Request('https://tanduna.test/api/v1/github/connections/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
        body: JSON.stringify({ projectSlug: 'neon-colony' }),
      }),
      app,
      token,
      save,
    );
    expect(start.status).toBe(201);
    const started = (await start.json()) as { authorizationUrl: string };
    const state = new URL(started.authorizationUrl).searchParams.get('state');
    expect(state).toBeTruthy();

    const callback = await handleGitHubConnectionCallback(
      new Request(
        `https://tanduna.test/api/v1/github/connections/callback?code=callback-code&state=${encodeURIComponent(state!)}`,
        { headers: { accept: 'application/json' } },
      ),
      app,
      token,
      save,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(callback.status).toBe(200);
    const completed = (await callback.json()) as {
      connectionId: string;
      projectSlug: string;
      candidates: Array<{ id: string }>;
    };
    expect(completed).toMatchObject({
      projectSlug: 'neon-colony',
      installationUrl: 'https://github.com/apps/tanduna-connect/installations/new',
    });
    expect(completed.connectionId).toMatch(/^ghc_/);

    const candidates = await handleGitHubConnectionCandidates(
      new Request(
        'https://tanduna.test/api/v1/github/connections/candidates?projectSlug=neon-colony',
      ),
      app,
      token,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    const candidateBody = await candidates.json();
    expect(candidateBody.candidates).toHaveLength(1);
    expect(candidateBody.installationUrl).toBe('https://github.com/apps/tanduna-connect/installations/new');
    expect(candidateBody.candidates[0].id).toBe(completed.candidates[0]!.id);

    const selection = await handleGitHubConnectionSelectWithResult(
      new Request('https://tanduna.test/api/v1/github/connections/select', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
        body: JSON.stringify({
          projectSlug: 'neon-colony',
          candidateId: completed.candidates[0]!.id,
        }),
      }),
      app,
      token,
      save,
    );
    const selected = selection.response;
    expect(selection.projectSlug).toBe('neon-colony');
    const selectedBody = await selected.json();
    expect(selectedBody.connection).toMatchObject({
      provider: 'github',
      repositoryId: '42',
      fullName: 'octo/neon-colony',
      visibility: 'PUBLIC',
      license: { spdxId: 'AGPL-3.0' },
    });
    expect(selectedBody.connection).not.toHaveProperty('installationId');
    expect(selectedBody.connection).not.toHaveProperty('connectedByUserId');

    const project = await handleProjectGitHubConnection(app, 'neon-colony', null);
    expect((await project.json()).connection.fullName).toBe('octo/neon-colony');
    const identity = await handleGitHubConnectionIdentity(app, token);
    expect((await identity.json()).identity).toMatchObject({ login: 'octo' });
    for (const response of [start, callback, candidates, selected, project, identity]) {
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('rejects an unauthenticated start without creating provider state', async () => {
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: adapter() },
    });
    const response = await handleGitHubConnectionStart(
      new Request('https://tanduna.test/api/v1/github/connections/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
        body: '{}',
      }),
      app,
      null,
      vi.fn(async () => undefined),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(app.db.githubConnectionStates).toHaveLength(0);
  });

  it('returns browser callbacks to the project and consumes an explicit cancellation', async () => {
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: adapter() },
    });
    const { token } = await app.signIn('bob@local.test', 'password123');
    const save = vi.fn(async () => undefined);
    const startRequest = () =>
      new Request('https://tanduna.test/api/v1/github/connections/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
        body: JSON.stringify({ projectSlug: 'neon-colony' }),
      });
    const started = await handleGitHubConnectionStart(startRequest(), app, token, save);
    const startBody = (await started.json()) as { authorizationUrl: string };
    const state = new URL(startBody.authorizationUrl).searchParams.get('state');
    const callback = await handleGitHubConnectionCallback(
      new Request(
        `https://tanduna.test/api/v1/github/connections/callback?code=callback-code&state=${encodeURIComponent(state!)}`,
      ),
      app,
      token,
      save,
    );
    expect(callback.status).toBe(303);
    expect(callback.headers.get('location')).toBe('/p/neon-colony?github=connected');

    const cancelledStart = await handleGitHubConnectionStart(startRequest(), app, token, save);
    const cancelledBody = (await cancelledStart.json()) as { authorizationUrl: string };
    const cancelledState = new URL(cancelledBody.authorizationUrl).searchParams.get('state');
    const cancelled = await handleGitHubConnectionCallback(
      new Request(
        `https://tanduna.test/api/v1/github/connections/callback?error=access_denied&state=${encodeURIComponent(cancelledState!)}`,
      ),
      app,
      token,
      save,
    );
    expect(cancelled.status).toBe(303);
    expect(cancelled.headers.get('location')).toBe('/p/neon-colony?github=cancelled');
    await expect(
      app.completeGitHubRepositoryConnection('usr_bob', {
        state: cancelledState!,
        code: 'cannot-replay',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('returns the GitHub App install or update entry when an explicit JSON callback has no candidates', async () => {
    const empty = adapter();
    if (empty.mode !== 'live') throw new Error('expected live adapter');
    empty.userClient.listInstallationRepositories = vi.fn(async () => []);
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: empty },
    });
    const { token } = await app.signIn('bob@local.test', 'password123');
    const start = await handleGitHubConnectionStart(
      new Request('https://tanduna.test/api/v1/github/connections/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
        body: JSON.stringify({ projectSlug: 'neon-colony' }),
      }),
      app,
      token,
      async () => undefined,
    );
    const started = (await start.json()) as { authorizationUrl: string };
    const state = new URL(started.authorizationUrl).searchParams.get('state');
    const callback = await handleGitHubConnectionCallback(
      new Request(
        `https://tanduna.test/api/v1/github/connections/callback?format=json&code=callback-code&state=${encodeURIComponent(state!)}`,
      ),
      app,
      token,
      async () => undefined,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(await callback.json()).toMatchObject({
      status: 'connected',
      candidates: [],
      installationUrl: 'https://github.com/apps/tanduna-connect/installations/new',
    });
    const candidates = await handleGitHubConnectionCandidates(
      new Request(
        'https://tanduna.test/api/v1/github/connections/candidates?projectSlug=neon-colony',
      ),
      app,
      token,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(await candidates.json()).toMatchObject({
      candidates: [],
      installationUrl: 'https://github.com/apps/tanduna-connect/installations/new',
    });
  });

  it('treats identity-only browser and JSON callbacks as connected without requesting installation', async () => {
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: adapter() },
    });
    const { token } = await app.signIn('alice@local.test', 'password123');
    const save = vi.fn(async () => undefined);
    const beginIdentity = async () => {
      const response = await handleGitHubConnectionStart(
        new Request('https://tanduna.test/api/v1/github/connections/start', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
          body: '{}',
        }),
        app,
        token,
        save,
      );
      const body = (await response.json()) as { authorizationUrl: string };
      const state = new URL(body.authorizationUrl).searchParams.get('state');
      if (!state) throw new Error('missing state');
      return state;
    };

    const browserState = await beginIdentity();
    const browser = await handleGitHubConnectionCallback(
      new Request(
        `https://tanduna.test/api/v1/github/connections/callback?code=browser-code&state=${encodeURIComponent(browserState)}`,
      ),
      app,
      token,
      save,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(browser.status).toBe(303);
    expect(browser.headers.get('location')).toBe('/app?github=connected');

    const jsonState = await beginIdentity();
    const json = await handleGitHubConnectionCallback(
      new Request(
        `https://tanduna.test/api/v1/github/connections/callback?format=json&code=json-code&state=${encodeURIComponent(jsonState)}`,
      ),
      app,
      token,
      save,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(await json.json()).toMatchObject({
      status: 'connected',
      projectSlug: null,
      candidates: [],
      installationUrl: null,
    });
  });
});

it('returns an actionable browser recovery page carrying only the bounded attempt for failed repository callbacks while retaining JSON errors', async () => {
  const app = await createSeededTestApp();
  const { token } = await app.signIn('bob@local.test', 'password123');
  for (const query of ['state=expired&code=callback-code', 'state=expired&error=server_error']) {
    const browser = await handleGitHubConnectionCallback(new Request(`https://tanduna.test/api/v1/github/connections/callback?${query}`), app, token, async () => {});
    expect(browser.status).toBe(303);
    expect(browser.headers.get('location')).toBe('/github/connection-error?attempt=expired');
    const json = await handleGitHubConnectionCallback(new Request(`https://tanduna.test/api/v1/github/connections/callback?format=json&${query}`), app, token, async () => {});
    expect(json.status).toBeGreaterThanOrEqual(400);
    expect(await json.json()).toHaveProperty('error');
  }
  // An out-of-bounds, missing, empty or repeated state is refused before the core is asked and
  // is never echoed to the browser; JSON callers get a 400, not a provider or core answer.
  for (const query of [
    'state=bad%2Fpath%3Cx%3E&code=callback-code',
    'code=callback-code',
    'state=&code=callback-code',
    'state=one&state=two&code=callback-code',
    `state=${'a'.repeat(129)}&error=server_error`,
    'state=one&state=two&error=access_denied',
  ]) {
    const browser = await handleGitHubConnectionCallback(new Request(`https://tanduna.test/api/v1/github/connections/callback?${query}`), app, token, async () => {});
    expect(browser.status).toBe(303);
    expect(browser.headers.get('location')).toBe('/github/connection-error');
    const json = await handleGitHubConnectionCallback(new Request(`https://tanduna.test/api/v1/github/connections/callback?format=json&${query}`), app, token, async () => {});
    expect(json.status).toBe(400);
    expect(await json.json()).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  }
  // A signed-out browser is sent to the same page with the attempt; JSON stays a 401.
  const signedOut = await handleGitHubConnectionCallback(new Request('https://tanduna.test/api/v1/github/connections/callback?state=expired&code=callback-code'), app, null, async () => {});
  expect(signedOut.headers.get('location')).toBe('/github/connection-error?attempt=expired');
  const signedOutJson = await handleGitHubConnectionCallback(new Request('https://tanduna.test/api/v1/github/connections/callback?format=json&state=expired&code=callback-code'), app, null, async () => {});
  expect(signedOutJson.status).toBe(401);
});

describe('project creation callbacks', () => {
  const startCreation = async (app: Awaited<ReturnType<typeof createSeededTestApp>>, token: string) => {
    const response = await handleGitHubConnectionStart(
      new Request('https://tanduna.test/api/v1/github/connections/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://tanduna.test' },
        body: JSON.stringify({ purpose: 'project_creation', projectSlug: null }),
      }),
      app,
      token,
      async () => undefined,
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { authorizationUrl: string; expiresAt: number };
    const state = new URL(body.authorizationUrl).searchParams.get('state');
    if (!state) throw new Error('missing state');
    expect(state).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(typeof body.expiresAt).toBe('number');
    return state;
  };

  it('returns connected and cancelled creation callbacks to the personal New route with the exact state as attempt', async () => {
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: adapter() } });
    const { token } = await app.signIn('bob@local.test', 'password123');
    const connectedState = await startCreation(app, token);
    const connected = await handleGitHubConnectionCallback(
      new Request(`https://tanduna.test/api/v1/github/connections/callback?code=callback-code&state=${encodeURIComponent(connectedState)}`),
      app,
      token,
      async () => undefined,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(connected.status).toBe(303);
    expect(connected.headers.get('location')).toBe(`/app/projects/new?github=connected&attempt=${encodeURIComponent(connectedState)}`);

    const cancelledState = await startCreation(app, token);
    const cancelled = await handleGitHubConnectionCallback(
      new Request(`https://tanduna.test/api/v1/github/connections/callback?error=access_denied&state=${encodeURIComponent(cancelledState)}`),
      app,
      token,
      async () => undefined,
    );
    expect(cancelled.status).toBe(303);
    expect(cancelled.headers.get('location')).toBe(`/app/projects/new?github=cancelled&attempt=${encodeURIComponent(cancelledState)}`);
    // The consumed state cannot become a confirmed connection afterwards.
    const replayed = await handleGitHubConnectionCallback(
      new Request(`https://tanduna.test/api/v1/github/connections/callback?code=late-code&state=${encodeURIComponent(cancelledState)}`),
      app,
      token,
      async () => undefined,
    );
    expect(replayed.status).toBe(303);
    expect(replayed.headers.get('location')).toBe(`/github/connection-error?attempt=${encodeURIComponent(cancelledState)}`);
  });

  it('does not let a repeated state parameter consume a valid creation state or reach the personal form', async () => {
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: adapter() } });
    const { token } = await app.signIn('bob@local.test', 'password123');
    const state = await startCreation(app, token);
    const save = vi.fn(async () => undefined);
    for (const query of [
      `state=${encodeURIComponent(state)}&state=other&code=callback-code`,
      `state=other&state=${encodeURIComponent(state)}&code=callback-code`,
      `state=${encodeURIComponent(state)}&state=${encodeURIComponent(state)}&error=access_denied`,
    ]) {
      const browser = await handleGitHubConnectionCallback(new Request(`https://tanduna.test/api/v1/github/connections/callback?${query}`), app, token, save);
      expect(browser.status).toBe(303);
      // Never `/app/projects/new` without a marker, and never the marker of an unconsumed state.
      expect(browser.headers.get('location')).toBe('/github/connection-error');
      const json = await handleGitHubConnectionCallback(new Request(`https://tanduna.test/api/v1/github/connections/callback?format=json&${query}`), app, token, save);
      expect(json.status).toBe(400);
    }
    expect(save).not.toHaveBeenCalled();
    // The valid state is still live: the ordinary single-state callback completes it.
    const completed = await handleGitHubConnectionCallback(
      new Request(`https://tanduna.test/api/v1/github/connections/callback?code=callback-code&state=${encodeURIComponent(state)}`),
      app,
      token,
      save,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(completed.status).toBe(303);
    expect(completed.headers.get('location')).toBe(`/app/projects/new?github=connected&attempt=${encodeURIComponent(state)}`);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('returns an install_required creation callback with the attempt and keeps the JSON answer unchanged', async () => {
    const empty = adapter();
    if (empty.mode !== 'live') throw new Error('expected live adapter');
    empty.userClient.listInstallationRepositories = vi.fn(async () => []);
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: empty } });
    const { token } = await app.signIn('bob@local.test', 'password123');
    const browserState = await startCreation(app, token);
    const browser = await handleGitHubConnectionCallback(
      new Request(`https://tanduna.test/api/v1/github/connections/callback?code=callback-code&state=${encodeURIComponent(browserState)}`),
      app,
      token,
      async () => undefined,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    expect(browser.headers.get('location')).toBe(`/app/projects/new?github=install_required&attempt=${encodeURIComponent(browserState)}`);

    const jsonState = await startCreation(app, token);
    const json = await handleGitHubConnectionCallback(
      new Request(`https://tanduna.test/api/v1/github/connections/callback?format=json&code=callback-code&state=${encodeURIComponent(jsonState)}`),
      app,
      token,
      async () => undefined,
      { GITHUB_APP_SLUG: 'tanduna-connect' },
    );
    const body = await json.json();
    expect(body).toMatchObject({ status: 'connected', purpose: 'project_creation', projectSlug: null, candidates: [] });
    expect(body).not.toHaveProperty('attempt');
  });
});
