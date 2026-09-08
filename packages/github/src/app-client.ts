import { createSign } from 'node:crypto';

export const DEFAULT_GITHUB_API_VERSION = '2026-03-10';
export const MAX_GITHUB_RESPONSE_BYTES = 1024 * 1024;

export interface GitHubHttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface GitHubHttpResponse {
  status: number;
  headers?: Record<string, string | undefined>;
  body: unknown;
}

export type GitHubHttpTransport = (request: GitHubHttpRequest) => Promise<GitHubHttpResponse>;

export interface GitHubAppClientOptions {
  appId: string | number;
  privateKey: string;
  userAgent: string;
  apiBaseUrl?: string;
  apiVersion?: string;
  requestTimeoutMs?: number;
  transport?: GitHubHttpTransport;
  now?: () => Date;
}

export interface GitHubInstallationToken {
  token: string;
  expiresAt: string;
  repositorySelection: 'all' | 'selected';
  permissions: Record<string, string>;
}

export interface GitHubActor {
  id: number;
  nodeId: string;
  login: string;
  htmlUrl: string;
}

export interface GitHubRepository {
  id: number;
  nodeId: string;
  name: string;
  fullName: string;
  owner: GitHubActor;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
}

export interface GitHubRepositoryLicense {
  key: string;
  name: string;
  spdxId: string | null;
  htmlUrl: string | null;
  path: string;
}

export interface GitHubRepositoryFacts {
  repository: GitHubRepository;
  license: GitHubRepositoryLicense | null;
}

export interface GitHubIssue {
  id: number;
  nodeId: string;
  number: number;
  title: string;
  state: 'open' | 'closed';
  htmlUrl: string;
  author: GitHubActor | null;
  assignees: GitHubActor[];
  labels: string[];
}

export interface GitHubPullRequest {
  id: number;
  nodeId: string;
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  merged: boolean;
  draft: boolean;
  htmlUrl: string;
  author: GitHubActor | null;
  head: { ref: string; sha: string };
  base: { ref: string; sha: string };
}

export interface GitHubPullRequestReview {
  id: number;
  nodeId: string;
  state: string;
  body: string;
  commitId: string | null;
  submittedAt: string | null;
  htmlUrl: string;
  author: GitHubActor | null;
}

export interface GitHubCheckRun {
  id: number;
  nodeId: string;
  name: string;
  status: 'queued' | 'in_progress' | 'completed' | 'waiting' | 'requested' | 'pending';
  conclusion: string | null;
  htmlUrl: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface GitHubCommitStatus {
  id: number;
  nodeId: string;
  state: 'error' | 'failure' | 'pending' | 'success';
  context: string;
  description: string | null;
  targetUrl: string | null;
  creator: GitHubActor | null;
}

export interface GitHubCombinedStatus {
  state: 'failure' | 'pending' | 'success';
  sha: string;
  totalCount: number;
  statuses: GitHubCommitStatus[];
}

export interface CreateGitHubDraftPullRequestInput {
  installationId: number;
  owner: string;
  repository: string;
  base: string;
  head: string;
  title: string;
  body: string;
}

export interface GitHubAppClient {
  createInstallationToken(installationId: number, repositoryIds?: number[], permissions?: { issues: 'write' }): Promise<GitHubInstallationToken>;
  listInstallationRepositories(installationId: number): Promise<GitHubRepository[]>;
  getRepositoryFacts(installationId: number, owner: string, repository: string): Promise<GitHubRepositoryFacts>;
  listIssues(installationId: number, owner: string, repository: string, state?: 'open' | 'closed' | 'all'): Promise<GitHubIssue[]>;
  listPullRequests(
    installationId: number,
    owner: string,
    repository: string,
    state?: 'open' | 'closed' | 'all',
  ): Promise<GitHubPullRequest[]>;
  listPullRequestReviews(
    installationId: number,
    owner: string,
    repository: string,
    pullNumber: number,
  ): Promise<GitHubPullRequestReview[]>;
  listCheckRuns(installationId: number, owner: string, repository: string, ref: string): Promise<GitHubCheckRun[]>;
  getCombinedStatus(installationId: number, owner: string, repository: string, ref: string): Promise<GitHubCombinedStatus>;
  createDraftPullRequest(input: CreateGitHubDraftPullRequestInput): Promise<GitHubPullRequest>;
}

export class GitHubApiError extends Error {
  readonly status: number;
  readonly responseBody: unknown;

  constructor(status: number, responseBody: unknown, message = `GitHub API request failed with status ${status}`) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.responseBody = responseBody;
  }
}

function encodeBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

export function createGitHubAppJwt(appId: string | number, privateKey: string, now = new Date()): string {
  if (`${appId}`.trim() === '') throw new Error('GitHub App id is required');
  if (privateKey.trim() === '') throw new Error('GitHub App private key is required');
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = encodeBase64Url(
    JSON.stringify({ iat: nowSeconds - 60, exp: nowSeconds + 9 * 60, iss: `${appId}` }),
  );
  const unsigned = `${header}.${payload}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(privateKey).toString('base64url')}`;
}

export function createFetchGitHubTransport(): GitHubHttpTransport {
  return async (request) => {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      redirect: 'error',
      ...(request.body === undefined ? {} : { body: request.body }),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    });
    const text = await readBoundedResponseText(response);
    let body: unknown = null;
    if (text !== '') {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body,
    };
  };
}

async function readBoundedResponseText(response: Response): Promise<string> {
  const declared = response.headers.get('content-length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > MAX_GITHUB_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error(`GitHub response exceeded ${MAX_GITHUB_RESPONSE_BYTES} bytes`);
  }
  if (!response.body) return '';

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_GITHUB_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error(`GitHub response exceeded ${MAX_GITHUB_RESPONSE_BYTES} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function record(value: unknown, context: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Malformed GitHub ${context} response`);
  return value as Record<string, unknown>;
}

function array(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Malformed GitHub ${context} response`);
  return value;
}

function text(value: unknown, context: string): string {
  if (typeof value !== 'string') throw new Error(`Malformed GitHub ${context} response`);
  return value;
}

function integer(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error(`Malformed GitHub ${context} response`);
  return Number(value);
}

function nullableText(value: unknown, context: string): string | null {
  if (value === null) return null;
  return text(value, context);
}

function actor(value: unknown): GitHubActor | null {
  if (value === null) return null;
  const item = record(value, 'actor');
  return {
    id: integer(item.id, 'actor id'),
    nodeId: text(item.node_id, 'actor node id'),
    login: text(item.login, 'actor login'),
    htmlUrl: text(item.html_url, 'actor html url'),
  };
}

function repository(value: unknown): GitHubRepository {
  const item = record(value, 'repository');
  return {
    id: integer(item.id, 'repository id'),
    nodeId: text(item.node_id, 'repository node id'),
    name: text(item.name, 'repository name'),
    fullName: text(item.full_name, 'repository full name'),
    owner: actor(item.owner) ?? (() => { throw new Error('Malformed GitHub repository owner response'); })(),
    private: typeof item.private === 'boolean' ? item.private : (() => { throw new Error('Malformed GitHub repository visibility response'); })(),
    htmlUrl: text(item.html_url, 'repository html url'),
    defaultBranch: text(item.default_branch, 'repository default branch'),
  };
}

function issue(value: unknown): GitHubIssue | null {
  const item = record(value, 'issue');
  if (item.pull_request !== undefined) return null;
  const state = text(item.state, 'issue state');
  if (state !== 'open' && state !== 'closed') throw new Error('Malformed GitHub issue state response');
  return {
    id: integer(item.id, 'issue id'),
    nodeId: text(item.node_id, 'issue node id'),
    number: integer(item.number, 'issue number'),
    title: text(item.title, 'issue title'),
    state,
    htmlUrl: text(item.html_url, 'issue html url'),
    author: actor(item.user),
    assignees: array(item.assignees ?? [], 'issue assignees').map((value) => actor(value)).filter((value): value is GitHubActor => value !== null),
    labels: array(item.labels ?? [], 'issue labels').map((value) => {
      if (typeof value === 'string') return value;
      return text(record(value, 'issue label').name, 'issue label name');
    }),
  };
}

function pullRequest(value: unknown): GitHubPullRequest {
  const item = record(value, 'pull request');
  const state = text(item.state, 'pull request state');
  if (state !== 'open' && state !== 'closed') throw new Error('Malformed GitHub pull request state response');
  const head = record(item.head, 'pull request head');
  const base = record(item.base, 'pull request base');
  return {
    id: integer(item.id, 'pull request id'),
    nodeId: text(item.node_id, 'pull request node id'),
    number: integer(item.number, 'pull request number'),
    title: text(item.title, 'pull request title'),
    body: item.body === null ? '' : text(item.body, 'pull request body'),
    state,
    merged: item.merged === true || item.merged_at !== null && item.merged_at !== undefined,
    draft: item.draft === true,
    htmlUrl: text(item.html_url, 'pull request html url'),
    author: actor(item.user),
    head: { ref: text(head.ref, 'pull request head ref'), sha: text(head.sha, 'pull request head sha') },
    base: { ref: text(base.ref, 'pull request base ref'), sha: text(base.sha, 'pull request base sha') },
  };
}

function review(value: unknown): GitHubPullRequestReview {
  const item = record(value, 'pull request review');
  return {
    id: integer(item.id, 'review id'),
    nodeId: text(item.node_id, 'review node id'),
    state: text(item.state, 'review state'),
    body: item.body === null ? '' : text(item.body, 'review body'),
    commitId: nullableText(item.commit_id, 'review commit id'),
    submittedAt: nullableText(item.submitted_at, 'review submitted at'),
    htmlUrl: text(item.html_url, 'review html url'),
    author: actor(item.user),
  };
}

function checkRun(value: unknown): GitHubCheckRun {
  const item = record(value, 'check run');
  const status = text(item.status, 'check run status');
  if (
    status !== 'queued' &&
    status !== 'in_progress' &&
    status !== 'completed' &&
    status !== 'waiting' &&
    status !== 'requested' &&
    status !== 'pending'
  ) {
    throw new Error('Malformed GitHub check run status response');
  }
  return {
    id: integer(item.id, 'check run id'),
    nodeId: text(item.node_id, 'check run node id'),
    name: text(item.name, 'check run name'),
    status,
    conclusion: nullableText(item.conclusion, 'check run conclusion'),
    htmlUrl: nullableText(item.html_url, 'check run html url'),
    startedAt: nullableText(item.started_at, 'check run started at'),
    completedAt: nullableText(item.completed_at, 'check run completed at'),
  };
}

function commitStatus(value: unknown): GitHubCommitStatus {
  const item = record(value, 'commit status');
  const state = text(item.state, 'commit status state');
  if (state !== 'error' && state !== 'failure' && state !== 'pending' && state !== 'success') {
    throw new Error('Malformed GitHub commit status state response');
  }
  return {
    id: integer(item.id, 'commit status id'),
    nodeId: text(item.node_id, 'commit status node id'),
    state,
    context: text(item.context, 'commit status context'),
    description: nullableText(item.description, 'commit status description'),
    targetUrl: nullableText(item.target_url, 'commit status target url'),
    creator: item.creator === undefined ? null : actor(item.creator),
  };
}

function nextLink(headers: Record<string, string | undefined> | undefined): string | null {
  const link = headers?.link ?? headers?.Link;
  if (!link) return null;
  for (const part of link.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match?.[1]) return match[1];
  }
  return null;
}

function positiveInteger(value: number, context: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${context} must be a positive safe integer`);
  return value;
}

function segment(value: string, context: string): string {
  if (value.trim() === '') throw new Error(`${context} is required`);
  return encodeURIComponent(value);
}

function configuredApiBase(value: string): { url: URL; href: string } {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('GitHub API base URL must be an absolute HTTP(S) URL');
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new Error('GitHub API base URL must be an absolute HTTP(S) URL without credentials, query, or fragment');
  }
  const loopback =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !loopback) {
    throw new Error('GitHub API base URL must use HTTPS unless it targets a loopback host');
  }
  const href = url.href.replace(/\/+$/, '');
  return { url, href };
}

function apiRequestUrl(value: string, base: URL): string {
  let candidate: URL;
  try {
    candidate = new URL(value);
  } catch {
    throw new Error('GitHub API request URL must be absolute');
  }
  const basePath = base.pathname.replace(/\/+$/, '');
  const pathAllowed =
    basePath === '' ||
    candidate.pathname === basePath ||
    candidate.pathname.startsWith(`${basePath}/`);
  if (
    (candidate.protocol !== 'https:' && candidate.protocol !== 'http:') ||
    candidate.origin !== base.origin ||
    candidate.username !== '' ||
    candidate.password !== '' ||
    candidate.hash !== '' ||
    !pathAllowed
  ) {
    throw new Error('GitHub API request URL must stay within the configured API base');
  }
  return candidate.href;
}

export function createGitHubAppClient(options: GitHubAppClientOptions): GitHubAppClient {
  const apiBase = configuredApiBase(options.apiBaseUrl ?? 'https://api.github.com');
  const apiBaseUrl = apiBase.href;
  const apiVersion = options.apiVersion ?? DEFAULT_GITHUB_API_VERSION;
  const timeoutMs = options.requestTimeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error('GitHub request timeout must be a positive integer');
  if (options.userAgent.trim() === '') throw new Error('GitHub user agent is required');
  const transport = options.transport ?? createFetchGitHubTransport();
  const now = options.now ?? (() => new Date());

  async function send(request: Omit<GitHubHttpRequest, 'headers' | 'signal'> & { token: string; appJwt?: boolean }): Promise<GitHubHttpResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await transport({
        method: request.method,
        url: apiRequestUrl(request.url, apiBase.url),
        ...(request.body === undefined ? {} : { body: request.body }),
        signal: controller.signal,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${request.token}`,
          'Content-Type': 'application/json',
          'User-Agent': options.userAgent,
          'X-GitHub-Api-Version': apiVersion,
        },
      });
      if (response.status < 200 || response.status >= 300) throw new GitHubApiError(response.status, response.body);
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  async function installationRequest(
    installationId: number,
    method: 'GET' | 'POST',
    url: string,
    body?: unknown,
  ): Promise<GitHubHttpResponse> {
    const installation = await client.createInstallationToken(installationId);
    return send({
      method,
      url,
      token: installation.token,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function installationPageResponses(
    installationId: number,
    firstUrl: string,
  ): Promise<GitHubHttpResponse[]> {
    const installation = await client.createInstallationToken(installationId);
    const responses: GitHubHttpResponse[] = [];
    let url: string | null = firstUrl;
    let pages = 0;
    while (url) {
      pages += 1;
      if (pages > 100) throw new Error('GitHub pagination exceeded 100 pages');
      const response = await send({ method: 'GET', url, token: installation.token });
      responses.push(response);
      url = nextLink(response.headers);
    }
    return responses;
  }

  async function installationPages(installationId: number, firstUrl: string, key?: string): Promise<unknown[]> {
    const values: unknown[] = [];
    const responses = await installationPageResponses(installationId, firstUrl);
    for (const response of responses) {
      const page = key ? array(record(response.body, key)[key], key) : array(response.body, 'list');
      values.push(...page);
    }
    return values;
  }

  const client: GitHubAppClient = {
    async createInstallationToken(installationId, repositoryIds, requestedPermissions) {
      positiveInteger(installationId, 'GitHub installation id');
      if (repositoryIds) repositoryIds.forEach((id) => positiveInteger(id, 'GitHub repository id'));
      const jwt = createGitHubAppJwt(options.appId, options.privateKey, now());
      const response = await send({
        method: 'POST',
        url: `${apiBaseUrl}/app/installations/${installationId}/access_tokens`,
        token: jwt,
        appJwt: true,
        body: JSON.stringify({ ...(repositoryIds ? { repository_ids: repositoryIds } : {}), ...(requestedPermissions ? { permissions: requestedPermissions } : {}) }),
      });
      const body = record(response.body, 'installation token');
      const selection = body.repository_selection;
      if (selection !== 'all' && selection !== 'selected') throw new Error('Malformed GitHub repository selection response');
      const permissions = record(body.permissions ?? {}, 'installation token permissions');
      const parsedPermissions: Record<string, string> = {};
      for (const [name, value] of Object.entries(permissions)) parsedPermissions[name] = text(value, 'permission');
      return {
        token: text(body.token, 'installation token'),
        expiresAt: text(body.expires_at, 'installation token expiry'),
        repositorySelection: selection,
        permissions: parsedPermissions,
      };
    },

    async listInstallationRepositories(installationId) {
      const values = await installationPages(installationId, `${apiBaseUrl}/installation/repositories?per_page=100`, 'repositories');
      return values.map(repository);
    },

    async getRepositoryFacts(installationId, owner, repositoryName) {
      const base = `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}`;
      const repositoryResponse = await installationRequest(installationId, 'GET', base);
      let license: GitHubRepositoryLicense | null = null;
      try {
        const licenseResponse = await installationRequest(installationId, 'GET', `${base}/license`);
        const body = record(licenseResponse.body, 'repository license');
        const item = record(body.license, 'repository license metadata');
        const spdx = text(item.spdx_id, 'repository license SPDX id');
        license = {
          key: text(item.key, 'repository license key'),
          name: text(item.name, 'repository license name'),
          spdxId: spdx === 'NOASSERTION' || spdx === 'OTHER' ? null : spdx,
          htmlUrl: nullableText(body.html_url, 'repository license html url'),
          path: text(body.path, 'repository license path'),
        };
      } catch (error) {
        if (!(error instanceof GitHubApiError) || error.status !== 404) throw error;
      }
      return { repository: repository(repositoryResponse.body), license };
    },

    async listIssues(installationId, owner, repositoryName, state = 'open') {
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/issues?state=${state}&per_page=100`,
      );
      return values.map(issue).filter((value): value is GitHubIssue => value !== null);
    },

    async listPullRequests(installationId, owner, repositoryName, state = 'open') {
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/pulls?state=${state}&per_page=100`,
      );
      return values.map(pullRequest);
    },

    async listPullRequestReviews(installationId, owner, repositoryName, pullNumber) {
      positiveInteger(pullNumber, 'GitHub pull number');
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/pulls/${pullNumber}/reviews?per_page=100`,
      );
      return values.map(review);
    },

    async listCheckRuns(installationId, owner, repositoryName, ref) {
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/commits/${segment(ref, 'GitHub ref')}/check-runs?per_page=100`,
        'check_runs',
      );
      return values.map(checkRun);
    },

    async getCombinedStatus(installationId, owner, repositoryName, ref) {
      const responses = await installationPageResponses(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/commits/${segment(ref, 'GitHub ref')}/status?per_page=100`,
      );
      const firstBody = record(responses[0]?.body, 'combined status');
      const state = text(firstBody.state, 'combined status state');
      if (state !== 'failure' && state !== 'pending' && state !== 'success') throw new Error('Malformed GitHub combined status state response');
      const sha = text(firstBody.sha, 'combined status sha');
      const totalCount = integer(firstBody.total_count, 'combined status count');
      const statuses: GitHubCommitStatus[] = [];
      for (const response of responses) {
        const body = record(response.body, 'combined status');
        if (
          text(body.state, 'combined status state') !== state ||
          text(body.sha, 'combined status sha') !== sha ||
          integer(body.total_count, 'combined status count') !== totalCount
        ) {
          throw new Error('Malformed GitHub combined status pagination response');
        }
        statuses.push(...array(body.statuses, 'combined statuses').map(commitStatus));
      }
      if (statuses.length !== totalCount) {
        throw new Error('Malformed GitHub combined status count response');
      }
      return {
        state,
        sha,
        totalCount,
        statuses,
      };
    },

    async createDraftPullRequest(input) {
      positiveInteger(input.installationId, 'GitHub installation id');
      const response = await installationRequest(
        input.installationId,
        'POST',
        `${apiBaseUrl}/repos/${segment(input.owner, 'GitHub owner')}/${segment(input.repository, 'GitHub repository')}/pulls`,
        { title: input.title, body: input.body, head: input.head, base: input.base, draft: true },
      );
      return pullRequest(response.body);
    },
  };

  return client;
}
