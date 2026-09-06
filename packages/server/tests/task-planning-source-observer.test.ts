import { describe, expect, it, vi } from 'vitest';
import {
  createGitHubTaskPlanningEvidenceAdapter,
  createPublicGitHubTaskPlanningEvidenceAdapter,
  taskPlanningEvidenceAdapterFromEnv,
} from '../src/task-planning-source-observer.js';
import type { ProjectRepositoryConnection } from '../src/models.js';
import type { TaskPlanningRequirements } from '../src/task-planning-requirements.js';
const sha = 'a'.repeat(40);
const connection = {
  id: 'connection',
  projectId: 'project',
  provider: 'github',
  installationId: 9,
  providerRepositoryId: '42',
  repositoryNodeId: 'R_42',
  ownerProviderId: '7',
  ownerNodeId: 'U_7',
  ownerLogin: 'octo',
  name: 'project',
  fullName: 'octo/project',
  htmlUrl: 'https://github.com/octo/project',
  defaultBranch: 'main',
  visibility: 'PUBLIC',
} as ProjectRepositoryConnection;
const pinned = (path = 'review/SKILL.md') => ({
  name: 'Review',
  repositoryUrl: 'https://github.com/octo/skills',
  commitSha: sha,
  path,
  downloadUrl: `https://raw.githubusercontent.com/octo/skills/${sha}/${path}`,
});
function requirements(): TaskPlanningRequirements {
  return {
    schemaVersion: 1,
    repository: {
      connectionId: 'connection',
      baseBranch: 'main',
      baseSha: sha,
    },
    models: null,
    deliverable: null,
    verification: null,
    acceptanceWorkflow: [],
    requiredSkills: [pinned()],
  };
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });
function fixture(
  mode: 'installation' | 'public',
  options: { maxCacheEntries?: number; concurrency?: number } = {},
) {
  let time = 1000;
  const token = vi.fn(async () => ({
    token: 'installation-only',
    expiresAt: '2099-01-01',
    repositorySelection: 'selected' as const,
    permissions: { contents: 'read' },
  }));
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    if (String(url).startsWith('https://raw.'))
      return new Response('# Review\nUse this document as data.', {
        headers: { 'content-type': 'text/plain' },
      });
    if (String(url).includes('/git/ref/'))
      return json({ ref: 'refs/heads/main', object: { type: 'commit', sha } });
    return json({
      id: 42,
      node_id: 'R_42',
      name: 'project',
      full_name: 'octo/project',
      private: false,
      html_url: connection.htmlUrl,
      owner: { id: 7, node_id: 'U_7', login: 'octo' },
    });
  });
  const adapter = (
    mode === 'public'
      ? createPublicGitHubTaskPlanningEvidenceAdapter
      : createGitHubTaskPlanningEvidenceAdapter
  )({
    appClient: { createInstallationToken: token },
    fetch: fetcher,
    now: () => time,
    ...options,
  });
  return {
    adapter,
    token,
    fetcher,
    setTime: (value: number) => {
      time = value;
    },
  };
}
describe.each(['installation', 'public'] as const)(
  'trusted %s task planning source observation adapter',
  (mode) => {
    it('uses existing GitHub connection configuration without new settings or network on construction', () => {
      expect(taskPlanningEvidenceAdapterFromEnv({})).toBeUndefined();
      expect(() => taskPlanningEvidenceAdapterFromEnv({ GITHUB_CONNECTION_MODE: 'live' })).toThrow(
        'requires',
      );
      const createInstallationToken = vi.fn();
      const appClient = {
        createInstallationToken,
      } as unknown as import('@multiplayer/github').GitHubAppClient;
      const userClient = {} as import('@multiplayer/github').GitHubUserClient;
      expect(
        taskPlanningEvidenceAdapterFromEnv({}, { mode: 'live', appClient, userClient })?.observe,
      ).toEqual(expect.any(Function));
      expect(createInstallationToken).not.toHaveBeenCalled();
    });
    it('returns exact successful facts and coalesces repeated task reads without refreshing observation time', async () => {
      const { adapter, token, fetcher, setTime } = fixture(mode);
      const [first, second] = await Promise.all([
        adapter.observe('project', requirements(), connection),
        adapter.observe('project', requirements(), connection),
      ]);
      expect(first).toEqual({
        repository: {
          projectId: 'project',
          connectionId: 'connection',
          repositoryUrl: connection.htmlUrl,
          visibility: 'PUBLIC',
          baseBranch: 'main',
          baseSha: sha,
          observedAt: 1000,
        },
        skills: [{ ...pinned(), name: undefined, observedAt: 1000 }],
      });
      expect(second).toEqual(first);
      expect(token).toHaveBeenCalledTimes(mode === 'installation' ? 1 : 0);
      expect(fetcher).toHaveBeenCalledTimes(3);
      setTime(1500);
      first.repository!.repositoryUrl = 'mutated';
      const cached = await adapter.observe('project', requirements(), connection);
      expect(cached).toEqual(second);
      expect(fetcher).toHaveBeenCalledTimes(3);
      setTime(302_000);
      const fresh = await adapter.observe('project', requirements(), connection);
      expect(fresh.repository!.observedAt).toBe(302_000);
      expect(fresh.skills[0]!.observedAt).toBe(302_000);
      expect(fetcher).toHaveBeenCalledTimes(6);
    });
    it('does not observe a missing, unrelated or private saved connection', async () => {
      const { adapter, token } = fixture(mode);
      const input = requirements();
      input.requiredSkills = [];
      for (const saved of [
        null,
        { ...connection, projectId: 'other' },
        { ...connection, id: 'other' },
        {
          ...connection,
          visibility: 'PRIVATE',
        } as unknown as ProjectRepositoryConnection,
      ]) {
        expect(await adapter.observe('project', input, saved)).toEqual({
          repository: null,
          skills: [],
        });
      }
      expect(token).not.toHaveBeenCalled();
    });
    it('binds cached repository facts to the exact saved installation/source identity', async () => {
      const { adapter, token, fetcher } = fixture(mode);
      await adapter.observe('project', requirements(), connection);
      await adapter.observe('project', requirements(), {
        ...connection,
        installationId: 10,
      });
      expect(token.mock.calls).toEqual(
        mode === 'installation'
          ? [
              [9, [42]],
              [10, [42]],
            ]
          : [],
      );
      expect(fetcher).toHaveBeenCalledTimes(5);
    });
    it('does not cache failure as successful evidence and retries a later available source', async () => {
      const { adapter, fetcher, setTime } = fixture(mode);
      const input = requirements();
      input.repository = null;
      fetcher.mockRejectedValueOnce(new Error('unavailable'));
      expect(await adapter.observe('project', input, null)).toEqual({
        repository: null,
        skills: [],
      });
      setTime(2000);
      expect((await adapter.observe('project', input, null)).skills[0]?.observedAt).toBe(2000);
      expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it('bounds the cache and refetches an evicted source', async () => {
      const { adapter, fetcher, setTime } = fixture(mode, {
        maxCacheEntries: 1,
      });
      const first = requirements();
      first.repository = null;
      const second = { ...first, requiredSkills: [pinned('other/SKILL.md')] };
      await adapter.observe('project', first, null);
      await adapter.observe('project', second, null);
      setTime(2000);
      expect((await adapter.observe('project', first, null)).skills[0]?.observedAt).toBe(2000);
      expect(fetcher).toHaveBeenCalledTimes(3);
    });
    it('bounds concurrent resource downloads across distinct tasks', async () => {
      const { adapter, fetcher } = fixture(mode, { concurrency: 2 });
      let active = 0,
        maximum = 0;
      fetcher.mockImplementation(async () => {
        active++;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active--;
        return new Response('# Skill\nA real bounded response.', {
          headers: { 'content-type': 'text/plain' },
        });
      });
      const inputs = Array.from({ length: 12 }, (_, index) => ({
        ...requirements(),
        repository: null,
        requiredSkills: [pinned(`skill-${index}/SKILL.md`)],
      }));
      const results = await Promise.all(
        inputs.map((input) => adapter.observe('project', input, null)),
      );
      expect(maximum).toBe(2);
      expect(results.every((result) => result.skills.length === 1)).toBe(true);
    });
    it('does not reuse cached facts after the saved stable identity changes', async () => {
      const { adapter, fetcher } = fixture(mode);
      expect(
        (await adapter.observe('project', requirements(), connection)).repository,
      ).not.toBeNull();
      const changed = await adapter.observe('project', requirements(), {
        ...connection,
        repositoryNodeId: 'different',
      });
      expect(changed.repository).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(4);
    });
  },
);
