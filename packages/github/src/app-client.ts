import { createSign } from 'node:crypto';

export const DEFAULT_GITHUB_API_VERSION = '2026-03-10';

export interface GitHubHttpRequest {
  method: 'GET' | 'POST' | 'PATCH';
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

export interface GitHubRepositoryUserPermission {
  userId: number;
  permission: 'admin' | 'write' | 'read' | 'none';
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
  /** Markdown as written; '' when the issue has no description. */
  body: string;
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
  /** When GitHub merged it, as GitHub reports it (ISO 8601), or null. */
  mergedAt: string | null;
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
  /** The link the writing App attached to the run. */
  detailsUrl: string | null;
  /** The GitHub App that owns the run, when GitHub reports it. */
  appId: number | null;
  /** The id the writing App attached to the run. */
  externalId: string | null;
}

export interface GitHubCheckSuite {
  /** The GitHub App that owns the suite, when GitHub reports it. */
  appId: number | null;
  appName: string | null;
  conclusion: string | null;
  /** Check runs in the suite. A workflow waiting for a maintainer's approval has none yet. */
  checkRunCount: number;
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

export interface GitHubPullRequestFile {
  filename: string;
  previousFilename: string | null;
  status: string;
  additions: number;
  deletions: number;
}

export type GitHubCheckRunConclusion = 'success' | 'failure' | 'neutral' | 'action_required';

export interface GitHubCheckRunOutput {
  title: string;
  summary: string;
  text?: string;
}

export interface WriteGitHubCheckRunInput {
  installationId: number;
  owner: string;
  repository: string;
  name: string;
  status: 'in_progress' | 'completed';
  conclusion: GitHubCheckRunConclusion | null;
  detailsUrl: string | null;
  externalId: string | null;
  output: GitHubCheckRunOutput;
  /** ISO 8601 completion time for a completed run; defaults to the time the body is built. */
  completedAt?: string;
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
  /** What one GitHub user may do on a repository; null when GitHub does not know the login. */
  getUserRepositoryPermission(
    installationId: number,
    repositoryId: number,
    owner: string,
    repository: string,
    username: string,
  ): Promise<GitHubRepositoryUserPermission | null>;
  /**
   * Open issues of one public repository, most recently updated first: one page, pull requests left
   * out. Null when `repositoryId` is no longer the public repository at that name.
   */
  listPublicIssues(installationId: number, repositoryId: number, owner: string, repository: string): Promise<GitHubIssue[] | null>;
  /** One issue of that repository; null when the number is not one of its issues or it is not public. */
  getPublicIssue(installationId: number, repositoryId: number, owner: string, repository: string, number: number): Promise<GitHubIssue | null>;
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
  /**
   * GitHub lists only each name's latest run by default (`filter=latest`). `filter: 'all'` with a check name
   * and App id returns every run of that App's check, so runs that share a commit cannot hide each other.
   */
  listCheckRuns(
    installationId: number,
    owner: string,
    repository: string,
    ref: string,
    options?: { checkName?: string; appId?: number; filter?: 'latest' | 'all' },
  ): Promise<GitHubCheckRun[]>;
  getCombinedStatus(installationId: number, owner: string, repository: string, ref: string): Promise<GitHubCombinedStatus>;
  /** One suite per App asked to check the commit, including those with no check run yet. */
  listCheckSuites(installationId: number, owner: string, repository: string, ref: string): Promise<GitHubCheckSuite[]>;
  createDraftPullRequest(input: CreateGitHubDraftPullRequestInput): Promise<GitHubPullRequest>;
  getPullRequest(installationId: number, owner: string, repository: string, pullNumber: number): Promise<GitHubPullRequest>;
  /** GitHub lists at most 3000 files for one pull request; `truncated` says when that cap was reached. */
  listPullRequestFiles(
    installationId: number,
    owner: string,
    repository: string,
    pullNumber: number,
  ): Promise<{ files: GitHubPullRequestFile[]; truncated: boolean }>;
  createCheckRun(input: WriteGitHubCheckRunInput & { headSha: string }): Promise<GitHubCheckRun>;
  updateCheckRun(input: WriteGitHubCheckRunInput & { checkRunId: number }): Promise<GitHubCheckRun>;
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
      ...(request.body === undefined ? {} : { body: request.body }),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    });
    const text = await response.text();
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
    body: typeof item.body === 'string' ? item.body : '',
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
    mergedAt: nullableText(item.merged_at ?? null, 'pull request merged at'),
    draft: item.draft === true,
    htmlUrl: text(item.html_url, 'pull request html url'),
    author: actor(item.user),
    head: { ref: text(head.ref, 'pull request head ref'), sha: text(head.sha, 'pull request head sha') },
    base: { ref: text(base.ref, 'pull request base ref'), sha: text(base.sha, 'pull request base sha') },
  };
}

function pullRequestFile(value: unknown): GitHubPullRequestFile {
  const item = record(value, 'pull request file');
  return {
    filename: text(item.filename, 'pull request file name'),
    previousFilename: item.previous_filename === undefined || item.previous_filename === null ? null : text(item.previous_filename, 'pull request previous file name'),
    status: text(item.status, 'pull request file status'),
    additions: integer(item.additions, 'pull request file additions'),
    deletions: integer(item.deletions, 'pull request file deletions'),
  };
}

const CHECK_RUN_TEXT_LIMIT = 65_535;

function checkRunBody(input: WriteGitHubCheckRunInput): Record<string, unknown> {
  if (input.name.trim() === '') throw new Error('GitHub check run name is required');
  if (input.status === 'completed' && input.conclusion === null) throw new Error('A completed GitHub check run needs a conclusion');
  if (input.status !== 'completed' && input.conclusion !== null) throw new Error('Only a completed GitHub check run has a conclusion');
  const clip = (value: string) => (value.length > CHECK_RUN_TEXT_LIMIT ? `${value.slice(0, CHECK_RUN_TEXT_LIMIT - 1)}…` : value);
  return {
    name: input.name,
    status: input.status,
    ...(input.conclusion === null ? {} : { conclusion: input.conclusion }),
    // Every completed write states its own time: an update of an already completed run would otherwise
    // keep the earlier completion time, and the Record compares this time with the merge.
    ...(input.status === 'completed' ? { completed_at: input.completedAt ?? new Date().toISOString() } : {}),
    ...(input.detailsUrl === null ? {} : { details_url: input.detailsUrl }),
    ...(input.externalId === null ? {} : { external_id: input.externalId }),
    output: {
      title: input.output.title.slice(0, 255),
      summary: clip(input.output.summary),
      ...(input.output.text === undefined ? {} : { text: clip(input.output.text) }),
    },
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
    detailsUrl: nullableText(item.details_url ?? null, 'check run details url'),
    appId: checkRunAppId(item.app),
    externalId: typeof item.external_id === 'string' && item.external_id !== '' ? item.external_id : null,
  };
}

function checkSuite(value: unknown): GitHubCheckSuite {
  const item = record(value, 'check suite');
  const name = item.app === null || item.app === undefined ? null : record(item.app, 'check suite app').name;
  return {
    appId: checkRunAppId(item.app),
    appName: typeof name === 'string' && name !== '' ? name : null,
    conclusion: nullableText(item.conclusion, 'check suite conclusion'),
    checkRunCount: integer(item.latest_check_runs_count, 'check suite run count'),
  };
}

function checkRunAppId(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const id = record(value, 'check run app').id;
  return Number.isSafeInteger(id) && (id as number) > 0 ? (id as number) : null;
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

export function createGitHubAppClient(options: GitHubAppClientOptions): GitHubAppClient {
  const apiBaseUrl = (options.apiBaseUrl ?? 'https://api.github.com').replace(/\/$/, '');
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
        url: request.url,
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
    method: 'GET' | 'POST' | 'PATCH',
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

  /**
   * Reads from a connected repository, with a token for its id only, while it is still public and still
   * has the connected name (GitHub redirects a renamed repository, and a name can change hands).
   * Checked before the read, so a repository known to be private is never asked for content, and
   * again after it, so one made private in between hands nothing on.
   */
  async function readPublicRepository(installationId: number, repositoryId: number, owner: string, repositoryName: string, path: string) {
    const base = `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}`;
    const { token } = await client.createInstallationToken(installationId, [repositoryId]);
    const stillPublic = async () => {
      const found = repository((await send({ method: 'GET', url: base, token })).body);
      return found.id === repositoryId && !found.private && found.fullName.toLowerCase() === `${owner}/${repositoryName}`.toLowerCase();
    };
    if (!(await stillPublic())) return null;
    const response = await send({ method: 'GET', url: `${base}${path}`, token });
    return (await stillPublic()) ? response : null;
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

    async getUserRepositoryPermission(installationId, repositoryId, owner, repositoryName, username) {
      const url = `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/collaborators/${segment(username, 'GitHub username')}/permission`;
      // The URL names the repository, and a name can change hands. This token reads that one id only.
      const installation = await client.createInstallationToken(installationId, [repositoryId]);
      let response: GitHubHttpResponse;
      try {
        response = await send({ method: 'GET', url, token: installation.token });
      } catch (error) {
        if (error instanceof GitHubApiError && error.status === 404) return null;
        throw error;
      }
      const body = record(response.body, 'repository permission');
      const permission = text(body.permission, 'repository permission level');
      if (permission !== 'admin' && permission !== 'write' && permission !== 'read' && permission !== 'none') {
        throw new Error('Malformed GitHub repository permission response');
      }
      const user = record(body.user, 'repository permission user');
      return { userId: integer(user.id, 'repository permission user id'), permission };
    },

    async listPublicIssues(installationId, repositoryId, owner, repositoryName) {
      // One page: this fills a picker, and an older issue can be named by its number.
      const response = await readPublicRepository(installationId, repositoryId, owner, repositoryName, '/issues?state=open&sort=updated&per_page=100');
      return response ? array(response.body, 'issues').map(issue).filter((value): value is GitHubIssue => value !== null) : null;
    },

    async getPublicIssue(installationId, repositoryId, owner, repositoryName, number) {
      positiveInteger(number, 'GitHub issue number');
      try {
        const response = await readPublicRepository(installationId, repositoryId, owner, repositoryName, `/issues/${number}`);
        const found = response ? issue(response.body) : null;
        return found?.state === 'open' ? found : null;
      } catch (error) {
        // 410 is an issue GitHub deleted.
        if (error instanceof GitHubApiError && (error.status === 404 || error.status === 410)) return null;
        throw error;
      }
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

    async listCheckRuns(installationId, owner, repositoryName, ref, options = {}) {
      const query = new URLSearchParams({ per_page: '100' });
      if (options.checkName !== undefined) query.set('check_name', options.checkName);
      if (options.appId !== undefined) query.set('app_id', String(options.appId));
      if (options.filter !== undefined) query.set('filter', options.filter);
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/commits/${segment(ref, 'GitHub ref')}/check-runs?${query.toString()}`,
        'check_runs',
      );
      return values.map(checkRun);
    },

    async listCheckSuites(installationId, owner, repositoryName, ref) {
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/commits/${segment(ref, 'GitHub ref')}/check-suites?per_page=100`,
        'check_suites',
      );
      return values.map(checkSuite);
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

    async getPullRequest(installationId, owner, repositoryName, pullNumber) {
      positiveInteger(pullNumber, 'GitHub pull number');
      const response = await installationRequest(
        installationId,
        'GET',
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/pulls/${pullNumber}`,
      );
      return pullRequest(response.body);
    },

    async listPullRequestFiles(installationId, owner, repositoryName, pullNumber) {
      positiveInteger(pullNumber, 'GitHub pull number');
      const values = await installationPages(
        installationId,
        `${apiBaseUrl}/repos/${segment(owner, 'GitHub owner')}/${segment(repositoryName, 'GitHub repository')}/pulls/${pullNumber}/files?per_page=100`,
      );
      return { files: values.map(pullRequestFile), truncated: values.length >= 3000 };
    },

    async createCheckRun(input) {
      positiveInteger(input.installationId, 'GitHub installation id');
      if (!/^[0-9a-f]{40}$/.test(input.headSha)) throw new Error('GitHub check run head sha must be a full commit id');
      const response = await installationRequest(
        input.installationId,
        'POST',
        `${apiBaseUrl}/repos/${segment(input.owner, 'GitHub owner')}/${segment(input.repository, 'GitHub repository')}/check-runs`,
        { ...checkRunBody(input), head_sha: input.headSha },
      );
      return checkRun(response.body);
    },

    async updateCheckRun(input) {
      positiveInteger(input.installationId, 'GitHub installation id');
      positiveInteger(input.checkRunId, 'GitHub check run id');
      const response = await installationRequest(
        input.installationId,
        'PATCH',
        `${apiBaseUrl}/repos/${segment(input.owner, 'GitHub owner')}/${segment(input.repository, 'GitHub repository')}/check-runs/${input.checkRunId}`,
        checkRunBody(input),
      );
      return checkRun(response.body);
    },
  };

  return client;
}
