import { DEFAULT_GITHUB_API_VERSION, type GitHubAppClient } from './app-client.js';

/** GitHub's API refuses requests without a User-Agent (403); the Workers runtime's fetch sends none. */
export const GITHUB_SOURCE_OBSERVER_USER_AGENT = 'Tanduna-Source-Observer';

export interface GitHubObservedSource {
  repositoryUrl: string;
  baseBranch: string;
  baseSha: string;
  observedAt: number;
}
export interface GitHubPinnedSkill {
  repositoryUrl: string;
  commitSha: string;
  path: string;
  downloadUrl: string;
}
export interface GitHubSourceIdentity {
  installationId: number;
  repositoryId: string;
  repositoryNodeId: string;
  ownerId: string;
  ownerNodeId: string;
  ownerLogin: string;
  name: string;
  fullName: string;
  htmlUrl: string;
}
export interface PublicGitHubSourceObservationOptions {
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}
export interface GitHubSourceObservationOptions extends PublicGitHubSourceObservationOptions {
  appClient: Pick<GitHubAppClient, 'createInstallationToken'>;
}
const FULL_SHA = /^[a-f0-9]{40}$/i;
const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}$/;
const API_BYTES = 256 * 1024;
const SKILL_BYTES = 128 * 1024;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Unobserved source');
  return value as Record<string, unknown>;
}
function forbiddenControl(value: string, allowLines = false): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code === 127 || (code <= 32 && !(allowLines && [9, 10, 13, 32].includes(code)));
  });
}
function canonicalRepository(url: string): { owner: string; name: string } | null {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/.exec(url);
  if (
    !match ||
    !OWNER.test(match[1]!) ||
    !REPOSITORY.test(match[2]!) ||
    ['.', '..'].includes(match[2]!) ||
    match[2]!.endsWith('.git')
  )
    return null;
  return { owner: match[1]!, name: match[2]! };
}
export function canonicalPinnedGitHubSkill(skill: GitHubPinnedSkill): string | null {
  const repo = canonicalRepository(skill.repositoryUrl);
  if (!repo || !FULL_SHA.test(skill.commitSha)) return null;
  const pieces = skill.path.split('/');
  if (
    pieces.at(-1) !== 'SKILL.md' ||
    pieces.some(
      (part) =>
        !part || part === '.' || part === '..' || forbiddenControl(part) || /[\\?#%]/.test(part),
    )
  )
    return null;
  const expected = `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${skill.commitSha.toLowerCase()}/${pieces.map(encodeURIComponent).join('/')}`;
  return skill.downloadUrl === expected ? expected : null;
}
/** Read-only source facts. Downloaded skill text is never returned, evaluated, or executed. */
export function createGitHubSourceObserver(options: GitHubSourceObservationOptions) {
  return createSourceObserver(options, {
    mode: 'installation',
    appClient: options.appClient,
  });
}
/** Explicit anonymous public-source availability reads; never proves installation access. */
export function createPublicGitHubSourceObserver(
  options: PublicGitHubSourceObservationOptions = {},
) {
  return createSourceObserver(options, { mode: 'public' });
}
function createSourceObserver(
  options: PublicGitHubSourceObservationOptions,
  authentication:
    | { mode: 'public' }
    | {
        mode: 'installation';
        appClient: GitHubSourceObservationOptions['appClient'];
      },
) {
  const fetcher = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    throw new Error('Invalid observation timeout');
  async function bounded<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Source read timed out'));
      }, timeoutMs);
    });
    try {
      return await Promise.race([work(controller.signal), timeout]);
    } finally {
      clearTimeout(timer!);
      controller.abort();
    }
  }
  async function get(
    url: string,
    limit: number,
    token?: string,
    api = false,
  ): Promise<{ text: string; type: string }> {
    return bounded(async (signal) => {
      const response = await fetcher(url, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        signal,
        headers: api
          ? {
              Accept: 'application/vnd.github+json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              'X-GitHub-Api-Version': DEFAULT_GITHUB_API_VERSION,
              'User-Agent': GITHUB_SOURCE_OBSERVER_USER_AGENT,
            }
          : { Accept: 'text/plain, text/markdown', 'User-Agent': GITHUB_SOURCE_OBSERVER_USER_AGENT },
      });
      if (response.status !== 200 || response.redirected || (response.url && response.url !== url))
        throw new Error('Unobserved source');
      const declared = response.headers.get('content-length');
      const encoding = response.headers.get('content-encoding')?.trim().toLowerCase();
      const identityEncoding = !encoding || encoding === 'identity';
      if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit))
        throw new Error('Source exceeds limit');
      if (!response.body) throw new Error('Empty source');
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          length += next.value.byteLength;
          if (length > limit) throw new Error('Source exceeds limit');
          chunks.push(next.value);
        }
        // Fetch decodes gzip/br/deflate while retaining their encoded Content-Length.
        // The streamed decoded-byte cap above always applies; equality only applies
        // when the header and stream describe the same identity representation.
        if (identityEncoding && declared !== null && Number(declared) !== length)
          throw new Error('Truncated source');
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return {
          text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
          type: response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '',
        };
      } finally {
        await reader.cancel().catch(() => {});
      }
    });
  }
  async function json(url: string, token?: string) {
    const response = await get(url, API_BYTES, token, true);
    if (!['application/json', 'application/vnd.github+json'].includes(response.type))
      throw new Error('Unexpected source type');
    return object(JSON.parse(response.text));
  }
  return {
    async repository(
      identity: GitHubSourceIdentity,
      baseBranch: string,
      baseSha: string,
    ): Promise<GitHubObservedSource | null> {
      try {
        const repo = canonicalRepository(identity.htmlUrl);
        const repositoryId = Number(identity.repositoryId);
        if (
          !repo ||
          !Number.isSafeInteger(repositoryId) ||
          repositoryId < 1 ||
          !Number.isSafeInteger(identity.installationId) ||
          identity.installationId < 1 ||
          repo.owner !== identity.ownerLogin ||
          repo.name !== identity.name ||
          identity.fullName !== `${repo.owner}/${repo.name}` ||
          !identity.repositoryNodeId ||
          !identity.ownerNodeId ||
          !/^[1-9][0-9]*$/.test(identity.ownerId) ||
          !FULL_SHA.test(baseSha) ||
          !baseBranch ||
          baseBranch.length > 255 ||
          forbiddenControl(baseBranch) ||
          Array.from(baseBranch).some((character) => '~^:?*[\\'.includes(character)) ||
          baseBranch.includes('..') ||
          baseBranch.startsWith('/') ||
          baseBranch.endsWith('/') ||
          baseBranch.includes('//')
        )
          return null;
        const normalizedSha = baseSha.toLowerCase();
        let token: string | undefined;
        if (authentication.mode === 'installation') {
          const installation = await bounded(() =>
            authentication.appClient.createInstallationToken(identity.installationId, [
              repositoryId,
            ]),
          );
          if (!installation.token) return null;
          token = installation.token;
        }
        const api = `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
        const facts = await json(api, token);
        const owner = object(facts.owner);
        if (
          facts.private !== false ||
          !Number.isSafeInteger(facts.id) ||
          !Number.isSafeInteger(owner.id) ||
          String(facts.id) !== identity.repositoryId ||
          facts.node_id !== identity.repositoryNodeId ||
          String(owner.id) !== identity.ownerId ||
          owner.node_id !== identity.ownerNodeId ||
          owner.login !== identity.ownerLogin ||
          facts.name !== identity.name ||
          facts.full_name !== identity.fullName ||
          facts.html_url !== identity.htmlUrl
        )
          return null;
        const branch = await json(`${api}/git/ref/heads/${encodeURIComponent(baseBranch)}`, token);
        const head = object(branch.object);
        if (
          branch.ref !== `refs/heads/${baseBranch}` ||
          head.type !== 'commit' ||
          typeof head.sha !== 'string' ||
          !FULL_SHA.test(head.sha)
        )
          return null;
        if (head.sha.toLowerCase() !== normalizedSha) {
          // GitHub includes comparison-wide file patches only on page 1. Page 2
          // retains ancestry facts even when a one-commit comparison has no rows.
          const comparison = await json(
            `${api}/compare/${normalizedSha}...${head.sha.toLowerCase()}?per_page=1&page=2`,
            token,
          );
          if (
            comparison.status !== 'ahead' ||
            object(comparison.base_commit).sha !== normalizedSha ||
            object(comparison.merge_base_commit).sha !== normalizedSha
          )
            return null;
        }
        return {
          repositoryUrl: identity.htmlUrl,
          baseBranch,
          baseSha: normalizedSha,
          observedAt: now(),
        };
      } catch {
        return null;
      }
    },
    async skill(
      skill: GitHubPinnedSkill,
    ): Promise<(GitHubPinnedSkill & { observedAt: number }) | null> {
      try {
        const url = canonicalPinnedGitHubSkill(skill);
        if (!url) return null;
        const response = await get(url, SKILL_BYTES);
        if (
          !['text/plain', 'text/markdown'].includes(response.type) ||
          !response.text.trim() ||
          forbiddenControl(response.text, true) ||
          /^\s*(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>])/i.test(response.text) ||
          !/^(?:#{1,6}\s+\S|---\s*$)/m.test(response.text)
        )
          return null;
        return {
          repositoryUrl: skill.repositoryUrl,
          commitSha: skill.commitSha.toLowerCase(),
          path: skill.path,
          downloadUrl: skill.downloadUrl,
          observedAt: now(),
        };
      } catch {
        return null;
      }
    },
  };
}
