import { describe, expect, it, vi } from 'vitest';

import {
  GitHubUserApiError,
  GitHubUserAuthorizationError,
  createGitHubUserClient,
  type GitHubUserInstallation,
} from '../src/user-client.js';
import type { GitHubHttpRequest, GitHubHttpResponse } from '../src/app-client.js';

const user = {
  id: 7,
  node_id: 'U_7',
  login: 'octo',
  name: 'Octo Cat',
  avatar_url: 'https://avatars.example.test/u/7',
  html_url: 'https://github.com/octo',
};
const account = { id: 7, node_id: 'U_7', login: 'octo', html_url: 'https://github.com/octo' };
const installation = {
  id: 99,
  account,
  repository_selection: 'selected',
  permissions: { metadata: 'read', contents: 'read' },
  target_type: 'User',
  html_url: 'https://github.com/settings/installations/99',
  suspended_at: null,
};
const publicRepository = {
  id: 42,
  node_id: 'R_42',
  name: 'public-project',
  full_name: 'octo/public-project',
  owner: account,
  private: false,
  html_url: 'https://github.com/octo/public-project',
  default_branch: 'main',
  permissions: { admin: true, maintain: true, push: true, pull: true },
};

function queued(...responses: GitHubHttpResponse[]) {
  const requests: GitHubHttpRequest[] = [];
  const transport = vi.fn(async (request: GitHubHttpRequest) => {
    requests.push(request);
    const response = responses.shift();
    if (!response) throw new Error('Unexpected request');
    return response;
  });
  return { requests, transport };
}

function client(transport: ReturnType<typeof queued>['transport']) {
  return createGitHubUserClient({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: 'https://tanduna.example.test/api/v1/github/callback',
    userAgent: 'Tanduna test',
    apiBaseUrl: 'https://api.example.test',
    loginBaseUrl: 'https://github.example.test',
    transport,
  });
}

describe('GitHub App user authorization client', () => {
  it('refuses cleartext non-loopback provider bases before sending OAuth credentials', () => {
    const options = {
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://tanduna.example.test/api/v1/github/callback',
      userAgent: 'Tanduna test',
    };
    expect(() => createGitHubUserClient({ ...options, apiBaseUrl: 'http://api.example.test' }))
      .toThrow('must use HTTPS unless it targets a loopback host');
    expect(() => createGitHubUserClient({ ...options, loginBaseUrl: 'http://github.example.test' }))
      .toThrow('must use HTTPS unless it targets a loopback host');
  });

  it('builds the exact authorization URL and exchanges the callback code', async () => {
    const fake = queued({
      status: 200,
      body: {
        access_token: 'ghu_access',
        token_type: 'bearer',
        scope: '',
        expires_in: 28_800,
        refresh_token: 'ghr_refresh',
        refresh_token_expires_in: 15_897_600,
      },
    });
    const api = client(fake.transport);

    expect(api.authorizationUrl('state value')).toBe(
      'https://github.example.test/login/oauth/authorize?client_id=client-id&redirect_uri=https%3A%2F%2Ftanduna.example.test%2Fapi%2Fv1%2Fgithub%2Fcallback&state=state+value',
    );
    await expect(api.exchangeCode('callback-code')).resolves.toEqual({
      accessToken: 'ghu_access',
      tokenType: 'bearer',
      scope: [],
      expiresInSeconds: 28_800,
      refreshToken: 'ghr_refresh',
      refreshTokenExpiresInSeconds: 15_897_600,
    });
    expect(fake.requests[0]).toMatchObject({
      method: 'POST',
      url: 'https://github.example.test/login/oauth/access_token',
    });
    expect(fake.requests[0]!.headers).toEqual({
      Accept: 'application/json',
      'User-Agent': 'Tanduna test',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(fake.requests[0]!.body!)).toEqual({
      client_id: 'client-id',
      client_secret: 'client-secret',
      code: 'callback-code',
      redirect_uri: 'https://tanduna.example.test/api/v1/github/callback',
    });
    expect(fake.requests[0]!.url).not.toContain('callback-code');
    expect(fake.requests[0]!.url).not.toContain('client-secret');
  });

  it('loads the authenticated GitHub user with a caller-owned token', async () => {
    const fake = queued({ status: 200, body: user });

    await expect(client(fake.transport).getAuthenticatedUser('ghu_access')).resolves.toEqual({
      id: 7,
      nodeId: 'U_7',
      login: 'octo',
      name: 'Octo Cat',
      avatarUrl: 'https://avatars.example.test/u/7',
      htmlUrl: 'https://github.com/octo',
    });
    expect(fake.requests[0]!.headers.Authorization).toBe('Bearer ghu_access');
    expect(fake.requests[0]!.headers['X-GitHub-Api-Version']).toBe('2026-03-10');
    expect(fake.requests[0]!.url).not.toContain('ghu_access');
  });

  it('paginates installations available to the user and keeps account identifiers', async () => {
    const fake = queued(
      {
        status: 200,
        headers: {
          link: '<https://api.example.test/user/installations?per_page=100&page=2>; rel="next"',
        },
        body: { total_count: 2, installations: [installation] },
      },
      {
        status: 200,
        body: {
          total_count: 2,
          installations: [
            {
              ...installation,
              id: 100,
              account: { id: 8, node_id: 'O_8', login: 'octo-org', html_url: null },
            },
          ],
        },
      },
    );

    const installations = await client(fake.transport).listInstallations('ghu_access');

    expect(installations.map((item) => [item.id, item.account.id, item.account.nodeId, item.account.login])).toEqual([
      [99, 7, 'U_7', 'octo'],
      [100, 8, 'O_8', 'octo-org'],
    ]);
    expect(fake.requests.map((request) => request.url)).toEqual([
      'https://api.example.test/user/installations?per_page=100',
      'https://api.example.test/user/installations?per_page=100&page=2',
    ]);
  });

  it('paginates repositories and returns installation, visibility, and supplied permissions', async () => {
    const fake = queued(
      {
        status: 200,
        headers: {
          link: '<https://api.example.test/user/installations/99/repositories?per_page=100&page=2>; rel="next"',
        },
        body: { total_count: 2, repositories: [publicRepository] },
      },
      {
        status: 200,
        body: {
          total_count: 2,
          repositories: [
            {
              ...publicRepository,
              id: 43,
              node_id: 'R_43',
              name: 'private-project',
              full_name: 'octo/private-project',
              private: true,
              html_url: 'https://github.com/octo/private-project',
              permissions: { admin: false, maintain: false, push: false, pull: true },
            },
          ],
        },
      },
    );
    const selectedInstallation: GitHubUserInstallation = {
      id: 99,
      account: { id: 7, nodeId: 'U_7', login: 'octo', htmlUrl: 'https://github.com/octo' },
      repositorySelection: 'selected',
      permissions: { metadata: 'read', contents: 'read' },
      targetType: 'User',
      htmlUrl: 'https://github.com/settings/installations/99',
      suspendedAt: null,
    };

    const repositories = await client(fake.transport).listInstallationRepositories(
      'ghu_access',
      selectedInstallation,
    );

    expect(repositories.map((item) => [item.installationId, item.installationAccount.nodeId])).toEqual([
      [99, 'U_7'],
      [99, 'U_7'],
    ]);
    expect(repositories.map((item) => item.repository.private)).toEqual([false, true]);
    expect(repositories[0]!.repository.permissions).toEqual({
      admin: true,
      maintain: true,
      push: true,
      pull: true,
    });
    expect(repositories[1]!.repository.permissions).toEqual({
      admin: false,
      maintain: false,
      push: false,
      pull: true,
    });
  });

  it('propagates caller cancellation to the transport', async () => {
    const transport = vi.fn(
      (request: GitHubHttpRequest) =>
        new Promise<GitHubHttpResponse>((_, reject) => {
          request.signal?.addEventListener('abort', () => reject(request.signal?.reason), { once: true });
        }),
    );
    const controller = new AbortController();
    const pending = createGitHubUserClient({
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://tanduna.example.test/api/v1/github/callback',
      userAgent: 'Tanduna test',
      apiBaseUrl: 'https://api.example.test',
      transport,
    }).getAuthenticatedUser('ghu_access', controller.signal);

    controller.abort(new Error('cancelled by caller'));

    await expect(pending).rejects.toThrow('cancelled by caller');
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('surfaces provider failures without putting credentials in the error', async () => {
    const failed = queued({ status: 503, body: { message: 'unavailable', token: 'ghu_access' } });
    const request = client(failed.transport).listInstallations('ghu_access');

    await expect(request).rejects.toMatchObject({
      name: 'GitHubUserApiError',
      status: 503,
      operation: 'user installations',
    });
    await request.catch((error: unknown) => {
      expect(error).toBeInstanceOf(GitHubUserApiError);
      expect(String(error)).not.toContain('ghu_access');
    });

    const denied = queued({ status: 200, body: { error: 'bad_verification_code' } });
    await expect(client(denied.transport).exchangeCode('bad-code')).rejects.toBeInstanceOf(
      GitHubUserAuthorizationError,
    );
  });

  it('rejects malformed paginated responses without manufacturing repositories', async () => {
    const malformed = queued({
      status: 200,
      body: { total_count: 1, installations: 'not-an-array' },
    });

    await expect(client(malformed.transport).listInstallations('ghu_access')).rejects.toThrow(
      'Malformed GitHub user installations installations response',
    );
    expect(malformed.transport).toHaveBeenCalledTimes(1);
  });
});
