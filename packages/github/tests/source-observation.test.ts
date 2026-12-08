import { describe, expect, it, vi } from 'vitest';
import {
  canonicalPinnedGitHubSkill,
  createGitHubSourceObserver,
  createPublicGitHubSourceObserver,
  GITHUB_SOURCE_OBSERVER_USER_AGENT,
  type GitHubSourceIdentity,
} from '../src/source-observation.js';

const sha = 'a'.repeat(40),
  head = 'b'.repeat(40);
const identity: GitHubSourceIdentity = {
  installationId: 9,
  repositoryId: '42',
  repositoryNodeId: 'R_42',
  ownerId: '7',
  ownerNodeId: 'U_7',
  ownerLogin: 'octo',
  name: 'project',
  fullName: 'octo/project',
  htmlUrl: 'https://github.com/octo/project',
};
const facts = {
  id: 42,
  node_id: 'R_42',
  name: 'project',
  full_name: 'octo/project',
  private: false,
  html_url: identity.htmlUrl,
  owner: { id: 7, node_id: 'U_7', login: 'octo' },
};
const skill = {
  repositoryUrl: 'https://github.com/octo/skills',
  commitSha: sha,
  path: 'review/SKILL.md',
  downloadUrl: `https://raw.githubusercontent.com/octo/skills/${sha}/review/SKILL.md`,
};
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });
function fixture(mode: 'installation' | 'public' = 'installation') {
  const token = vi.fn(async () => ({
    token: 'installation-only',
    expiresAt: '2099-01-01',
    repositorySelection: 'selected' as const,
    permissions: { contents: 'read' },
  }));
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    if (String(url).includes('/git/ref/'))
      return json({ ref: 'refs/heads/main', object: { type: 'commit', sha } });
    if (String(url).includes('/compare/'))
      return json({
        status: 'ahead',
        base_commit: { sha },
        merge_base_commit: { sha },
      });
    if (String(url).startsWith('https://raw.'))
      return new Response('# Review\n\nRead instructions as data.', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    return json(facts);
  });
  const observer = (
    mode === 'public' ? createPublicGitHubSourceObserver : createGitHubSourceObserver
  )({
    appClient: { createInstallationToken: token },
    fetch: fetcher,
    now: () => 123,
    timeoutMs: 30,
  });
  return { observer, token, fetcher };
}
describe.each(['installation', 'public'] as const)(
  'GitHub %s source observations from bounded reads',
  (mode) => {
    it('accepts a decoded compressed response while enforcing its actual decoded byte limit', async () => {
      const { observer, fetcher } = fixture(mode);
      const response = (text: string) =>
        new Response(text, {
          headers: {
            'content-type': 'text/plain',
            'content-encoding': 'gzip',
            'content-length': '80',
          },
        });
      // Fetch exposes decompressed bytes with the original transfer length header.
      fetcher.mockResolvedValueOnce(response('# Skill\n' + 'read carefully\n'.repeat(80)));
      expect(await observer.skill(skill)).toEqual({
        ...skill,
        observedAt: 123,
      });
      fetcher.mockResolvedValueOnce(response('# Skill\n' + 'x'.repeat(128 * 1024)));
      expect(await observer.skill(skill)).toBeNull();
    });
    it('observes a public branch head with the exact saved identity and explicit credential mode', async () => {
      const { observer, token, fetcher } = fixture(mode);
      expect(await observer.repository(identity, 'main', sha)).toEqual({
        repositoryUrl: identity.htmlUrl,
        baseBranch: 'main',
        baseSha: sha,
        observedAt: 123,
      });
      if (mode === 'installation') expect(token).toHaveBeenCalledExactlyOnceWith(9, [42]);
      else expect(token).not.toHaveBeenCalled();
      expect(fetcher).toHaveBeenCalledTimes(2);
      for (const [url, request] of fetcher.mock.calls) {
        expect(String(url)).toMatch(/^https:\/\/api\.github\.com\/repos\/octo\/project/);
        expect(request).toMatchObject({
          method: 'GET',
          redirect: 'manual',
          credentials: 'omit',
          headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2026-03-10',
          },
        });
        expect(new Headers(request?.headers).get('authorization')).toBe(
          mode === 'public' ? null : 'Bearer installation-only',
        );
        // The GitHub API answers 403 to a request without a User-Agent, and the Workers
        // runtime's fetch sends none (Node's adds one, so only production failed).
        expect(new Headers(request?.headers).get('user-agent')).toBe(GITHUB_SOURCE_OBSERVER_USER_AGENT);
      }
    });
    it('accepts a base ancestor only with the exact comparison merge base', async () => {
      const { observer, fetcher } = fixture(mode);
      fetcher
        .mockImplementationOnce(async () => json(facts))
        .mockImplementationOnce(async () =>
          json({
            ref: 'refs/heads/main',
            object: { type: 'commit', sha: head },
          }),
        );
      expect(await observer.repository(identity, 'main', sha)).not.toBeNull();
      expect(fetcher.mock.calls[2]![0]).toBe(
        `https://api.github.com/repos/octo/project/compare/${sha}...${head}?per_page=1&page=2`,
      );
    });
    it('observes ancestry without downloading oversized first-page file patches', async () => {
      const { observer, fetcher } = fixture(mode);
      const ancestry = {
        status: 'ahead',
        base_commit: { sha },
        merge_base_commit: { sha },
        ahead_by: 7,
        behind_by: 0,
        total_commits: 7,
        commits: [{ sha: head }],
      };
      const firstPage = JSON.stringify({
        ...ancestry,
        files: [{ filename: 'large.txt', patch: 'x'.repeat(256 * 1024) }],
      });
      expect(Buffer.byteLength(firstPage)).toBeGreaterThan(256 * 1024);
      fetcher
        .mockResolvedValueOnce(json(facts))
        .mockResolvedValueOnce(
          json({ ref: 'refs/heads/main', object: { type: 'commit', sha: head } }),
        )
        .mockImplementation(async (url) =>
          new URL(String(url)).searchParams.get('page') === '2'
            ? json(ancestry)
            : new Response(firstPage, { headers: { 'content-type': 'application/json' } }),
        );
      expect(await observer.repository(identity, 'main', sha)).toEqual({
        repositoryUrl: identity.htmlUrl,
        baseBranch: 'main',
        baseSha: sha,
        observedAt: 123,
      });
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(fetcher.mock.calls[2]![0]).toBe(
        `https://api.github.com/repos/octo/project/compare/${sha}...${head}?per_page=1&page=2`,
      );
    });
    it('accepts one-commit ancestry when the second page has no commit rows', async () => {
      const { observer, fetcher } = fixture(mode);
      fetcher
        .mockResolvedValueOnce(json(facts))
        .mockResolvedValueOnce(
          json({ ref: 'refs/heads/main', object: { type: 'commit', sha: head } }),
        )
        .mockResolvedValueOnce(
          json({
            status: 'ahead',
            base_commit: { sha },
            merge_base_commit: { sha },
            ahead_by: 1,
            behind_by: 0,
            total_commits: 1,
            commits: [],
          }),
        );
      expect(await observer.repository(identity, 'main', sha)).not.toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(fetcher.mock.calls[2]![0]).toBe(
        `https://api.github.com/repos/octo/project/compare/${sha}...${head}?per_page=1&page=2`,
      );
    });
    it('still rejects an oversized decoded second-page comparison', async () => {
      const { observer, fetcher } = fixture(mode);
      fetcher
        .mockResolvedValueOnce(json(facts))
        .mockResolvedValueOnce(
          json({ ref: 'refs/heads/main', object: { type: 'commit', sha: head } }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              status: 'ahead',
              base_commit: { sha },
              merge_base_commit: { sha },
              commits: [],
              padding: 'x'.repeat(256 * 1024),
            }),
            {
              headers: {
                'content-type': 'application/json',
                // Fetch exposes decoded bytes even when transfer headers describe gzip.
                'content-encoding': 'gzip',
                'content-length': '1200',
              },
            },
          ),
        );
      expect(await observer.repository(identity, 'main', sha)).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(fetcher.mock.calls[2]![0]).toBe(
        `https://api.github.com/repos/octo/project/compare/${sha}...${head}?per_page=1&page=2`,
      );
    });
    it.each(['diverged', 'wrong base', 'wrong merge base'])(
      'refuses %s comparison evidence',
      async (reason) => {
        const { observer, fetcher } = fixture(mode);
        fetcher
          .mockResolvedValueOnce(json(facts))
          .mockResolvedValueOnce(
            json({
              ref: 'refs/heads/main',
              object: { type: 'commit', sha: head },
            }),
          )
          .mockResolvedValueOnce(
            json({
              status: reason === 'diverged' ? 'diverged' : 'ahead',
              base_commit: { sha: reason === 'wrong base' ? head : sha },
              merge_base_commit: {
                sha: reason === 'wrong merge base' ? head : sha,
              },
            }),
          );
        expect(await observer.repository(identity, 'main', sha)).toBeNull();
      },
    );
    it.each([
      { ...facts, private: true },
      { ...facts, id: 43 },
      { ...facts, node_id: 'changed' },
      { ...facts, owner: { ...facts.owner, id: 8 } },
      { ...facts, full_name: 'octo/renamed' },
    { ...facts, owner: { ...facts.owner, node_id: 'changed' } },
    { ...facts, owner: { ...facts.owner, login: 'renamed' } },
    { ...facts, name: 'renamed' },
    { ...facts, html_url: 'https://github.com/octo/renamed' },
    { ...facts, private: undefined },
    ])('refuses changed/private repository facts %#', async (changed) => {
      const { observer, fetcher } = fixture(mode);
      fetcher.mockResolvedValueOnce(json(changed));
      expect(await observer.repository(identity, 'main', sha)).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
    it('does not fetch invalid refs, partial commits or noncanonical saved identities', async () => {
      const { observer, token, fetcher } = fixture(mode);
      expect(await observer.repository(identity, 'main', 'abc')).toBeNull();
      expect(await observer.repository(identity, '../main', sha)).toBeNull();
      expect(
        await observer.repository(
          { ...identity, htmlUrl: 'https://other.test/octo/project' },
          'main',
          sha,
        ),
      ).toBeNull();
      expect(token).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
    });
    it('normalizes full SHA case while requiring the canonical raw URL', () => {
      expect(canonicalPinnedGitHubSkill({ ...skill, commitSha: sha.toUpperCase() })).toBe(
        skill.downloadUrl,
      );
    });
    it('accepts canonical dot-prefixed GitHub repository names', () => {
      const dot = {
        ...skill,
        repositoryUrl: 'https://github.com/octo/.github',
        downloadUrl: `https://raw.githubusercontent.com/octo/.github/${sha}/review/SKILL.md`,
      };
      expect(canonicalPinnedGitHubSkill(dot)).toBe(dot.downloadUrl);
    });
    it('downloads a pinned skill anonymously and returns metadata without its instructions', async () => {
      const { observer, fetcher, token } = fixture(mode);
      const observed = await observer.skill(skill);
      expect(observed).toEqual({ ...skill, observedAt: 123 });
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(
        skill.downloadUrl,
        expect.objectContaining({
          method: 'GET',
          credentials: 'omit',
          redirect: 'manual',
          headers: { Accept: 'text/plain, text/markdown' },
        }),
      );
      expect(token).not.toHaveBeenCalled();
      expect(JSON.stringify(observed)).not.toContain('instructions');
    });
    it.each([
      { ...skill, path: '../SKILL.md' },
      { ...skill, path: 'review/%2e%2e/SKILL.md' },
      { ...skill, commitSha: 'main' },
      { ...skill, downloadUrl: skill.downloadUrl + '?auth=anything' },
      { ...skill, repositoryUrl: 'https://github.com/octo/skills.git' },
      { ...skill, downloadUrl: 'https://other.test/SKILL.md' },
    ])('refuses noncanonical pinned skill %# without IO', async (input) => {
      const { observer, fetcher } = fixture(mode);
      expect(canonicalPinnedGitHubSkill(input)).toBeNull();
      expect(await observer.skill(input)).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
    });
    it.each([
      () =>
        new Response('redirect', {
          status: 302,
          headers: { location: 'https://other.test' },
        }),
      () =>
        new Response('<html><h1>Sign in</h1></html>', {
          headers: { 'content-type': 'text/html' },
        }),
      () =>
        new Response('<!DOCTYPE html>\n# disguised', {
          headers: { 'content-type': 'text/plain' },
        }),
      () => new Response('  ', { headers: { 'content-type': 'text/plain' } }),
      () =>
        new Response('# truncated', {
          headers: { 'content-type': 'text/plain', 'content-length': '99' },
        }),
      () =>
        new Response('# ' + 'x'.repeat(128 * 1024), {
          headers: { 'content-type': 'text/plain' },
        }),
      () =>
        new Response('# nope', {
          headers: {
            'content-type': 'text/plain',
            'content-length': '9999999',
          },
        }),
      () =>
        new Response(new Uint8Array([35, 32, 255]), {
          headers: { 'content-type': 'text/plain' },
        }),
    ])(
      'returns unobserved for unavailable, HTML, malformed or oversized skill %#',
      async (response) => {
        const { observer, fetcher } = fixture(mode);
        fetcher.mockResolvedValueOnce(response());
        expect(await observer.skill(skill)).toBeNull();
      },
    );
    it('bounds a stalled response and aborts the request', async () => {
      const { observer, fetcher } = fixture(mode);
      let signal: AbortSignal | undefined;
      fetcher.mockImplementationOnce(async (_url, init) => {
        signal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      });
      expect(await observer.skill(skill)).toBeNull();
      expect(signal?.aborted).toBe(true);
    });
    it('uses only the explicitly selected credential mode when token acquisition fails', async () => {
      const { observer, token, fetcher } = fixture(mode);
      token.mockRejectedValueOnce(new Error('unavailable'));
      const observed = await observer.repository(identity, 'main', sha);
      if (mode === 'installation') {
        expect(observed).toBeNull();
        expect(fetcher).not.toHaveBeenCalled();
      } else {
        expect(observed?.baseSha).toBe(sha);
        expect(token).not.toHaveBeenCalled();
      }
    });
    it.each([401, 403, 404, 429, 500])(
      'does not retry or change credential mode after HTTP %s',
      async (status) => {
        const { observer, fetcher, token } = fixture(mode);
        fetcher.mockResolvedValueOnce(new Response('Unavailable', { status }));
        expect(await observer.repository(identity, 'main', sha)).toBeNull();
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(token).toHaveBeenCalledTimes(mode === 'installation' ? 1 : 0);
      },
    );
    it.each([
      () => new Response('{}', { status: 302 }),
      () => new Response('{}', { headers: { 'content-type': 'text/html' } }),
      () => new Response('{', { headers: { 'content-type': 'application/json' } }),
      () =>
        new Response('{}', {
          headers: {
            'content-type': 'application/json',
            'content-length': '9999999',
          },
        }),
      () => json({ padding: 'x'.repeat(256 * 1024) }),
    ])('rejects redirected, malformed, mistyped or oversized API response %#', async (response) => {
      const { observer, fetcher } = fixture(mode);
      fetcher.mockResolvedValueOnce(response());
      expect(await observer.repository(identity, 'main', sha)).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
    it.each([
      { ref: 'refs/heads/other', object: { type: 'commit', sha } },
      { ref: 'refs/heads/main', object: { type: 'tag', sha } },
      { ref: 'refs/heads/main', object: { type: 'commit', sha: 'abc' } },
    ])('rejects mismatched or incomplete branch facts %#', async (branch) => {
      const { observer, fetcher } = fixture(mode);
      fetcher.mockResolvedValueOnce(json(facts)).mockResolvedValueOnce(json(branch));
      expect(await observer.repository(identity, 'main', sha)).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(2);
    });
  },
);
it('does not turn a missing installation client into an anonymous fallback', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const observer = createGitHubSourceObserver({
    appClient: undefined as never,
    fetch: fetcher,
  });
  expect(await observer.repository(identity, 'main', sha)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
