import type { GitHubAppClient, GitHubUserClient } from '@multiplayer/github';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedApp } from '../../src/seed.js';
import type { GitHubConnectionAdapter } from '../../src/source-control.js';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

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
  const userClient: GitHubUserClient = {
    authorizationUrl: (state) => `https://github.test/oauth?state=${encodeURIComponent(state)}`,
    exchangeCode: vi.fn(async () => ({
      accessToken: 'ghu_pg_callback_only',
      tokenType: 'bearer',
      scope: [],
      expiresInSeconds: 28_800,
      refreshToken: 'ghr_pg_callback_only',
      refreshTokenExpiresInSeconds: 15_897_600,
    })),
    getAuthenticatedUser: vi.fn(async () => ({
      id: 7,
      nodeId: 'U_7',
      login: 'octo',
      name: 'Octo Cat',
      avatarUrl: 'https://avatars.github.test/7',
      htmlUrl: 'https://github.com/octo',
    })),
    listInstallations: vi.fn(async () => [
      {
        id: 99,
        account,
        repositorySelection: 'selected' as const,
        permissions: { contents: 'write' },
        targetType: 'User',
        htmlUrl: 'https://github.com/settings/installations/99',
        suspendedAt: null,
      },
    ]),
    listInstallationRepositories: vi.fn(async () => [
      { installationId: 99, installationAccount: account, repository },
    ]),
  };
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
  } as unknown as GitHubAppClient;
  return { mode: 'live', userClient, appClient };
}

function stateFrom(url: string): string {
  const state = new URL(url).searchParams.get('state');
  if (!state) throw new Error('missing state');
  return state;
}

describe.skipIf(!PG_ENABLED)('Postgres GitHub repository connection', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await seedApp(harness.app);
    harness.app.adapters.githubConnection = adapter();
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('persists identity, candidate, refreshed public repository and license facts without callback tokens', async () => {
    const begun = await harness.app.beginGitHubRepositoryConnection('usr_bob', 'neon-colony');
    const completed = await harness.app.completeGitHubRepositoryConnection('usr_bob', {
      state: stateFrom(begun.authorizationUrl),
      code: 'oauth-code',
    });
    const connected = await harness.app.connectGitHubRepository('usr_bob', {
      projectSlug: 'neon-colony',
      candidateId: completed.candidates[0]!.id,
    });

    expect(await harness.app.getSourceControlIdentity('usr_bob')).toMatchObject({
      providerUserId: '7',
      providerNodeId: 'U_7',
      login: 'octo',
    });
    expect(await harness.app.getProjectRepositoryConnection('neon-colony', null)).toEqual(
      connected,
    );
    expect(connected).toMatchObject({
      providerRepositoryId: '42',
      fullName: 'octo/neon-colony',
      licenseSpdx: 'AGPL-3.0',
    });
    const persistedText = await harness.owner.query<{ body: string }>(
      `SELECT concat_ws(' ',
         (SELECT string_agg(row_to_json(i)::text, ' ') FROM source_control_identities i),
         (SELECT string_agg(row_to_json(s)::text, ' ') FROM github_connection_states s),
         (SELECT string_agg(row_to_json(c)::text, ' ') FROM github_repository_candidates c),
         (SELECT string_agg(row_to_json(r)::text, ' ') FROM repositories r)
       ) AS body`,
    );
    expect(persistedText.rows[0]?.body).not.toContain('ghu_pg_callback_only');
    expect(persistedText.rows[0]?.body).not.toContain('ghr_pg_callback_only');

    const cancelledStart = await harness.app.beginGitHubRepositoryConnection('usr_alice');
    const cancelledState = stateFrom(cancelledStart.authorizationUrl);
    await expect(
      harness.app.cancelGitHubRepositoryConnection('usr_alice', cancelledState),
    ).resolves.toMatchObject({ projectSlug: null });
    await expect(
      harness.app.completeGitHubRepositoryConnection('usr_alice', {
        state: cancelledState,
        code: 'cannot-replay',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
