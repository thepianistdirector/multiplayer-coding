import {
  DEFAULT_GITHUB_API_VERSION,
  createFetchGitHubTransport,
  type GitHubHttpResponse,
  type GitHubHttpTransport,
} from './app-client.js';

export interface GitHubUserClientOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  userAgent: string;
  apiBaseUrl?: string;
  loginBaseUrl?: string;
  apiVersion?: string;
  requestTimeoutMs?: number;
  transport?: GitHubHttpTransport;
}

export interface GitHubUserAccessToken {
  accessToken: string;
  tokenType: string;
  scope: string[];
  expiresInSeconds: number | null;
  refreshToken: string | null;
  refreshTokenExpiresInSeconds: number | null;
}

export interface GitHubAuthenticatedUser {
  id: number;
  nodeId: string;
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
}

export interface GitHubInstallationAccount {
  id: number;
  nodeId: string;
  login: string;
  htmlUrl: string | null;
}

export interface GitHubUserInstallation {
  id: number;
  account: GitHubInstallationAccount;
  repositorySelection: 'all' | 'selected';
  permissions: Record<string, string>;
  targetType: string;
  htmlUrl: string;
  suspendedAt: string | null;
}

export type GitHubUserRepositoryPermissions = Partial<
  Record<'admin' | 'maintain' | 'push' | 'pull', boolean>
>;

export interface GitHubUserRepository {
  id: number;
  nodeId: string;
  name: string;
  fullName: string;
  owner: GitHubInstallationAccount;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
  permissions: GitHubUserRepositoryPermissions | null;
}

export interface GitHubUserRepositoryAccess {
  installationId: number;
  installationAccount: GitHubInstallationAccount;
  repository: GitHubUserRepository;
}

export interface GitHubUserClient {
  authorizationUrl(state: string): string;
  exchangeCode(code: string, signal?: AbortSignal): Promise<GitHubUserAccessToken>;
  getAuthenticatedUser(accessToken: string, signal?: AbortSignal): Promise<GitHubAuthenticatedUser>;
  listInstallations(accessToken: string, signal?: AbortSignal): Promise<GitHubUserInstallation[]>;
  listInstallationRepositories(
    accessToken: string,
    installation: GitHubUserInstallation,
    signal?: AbortSignal,
  ): Promise<GitHubUserRepositoryAccess[]>;
}

export class GitHubUserApiError extends Error {
  readonly status: number;
  readonly operation: string;

  constructor(status: number, operation: string) {
    super(`GitHub ${operation} request failed with status ${status}`);
    this.name = 'GitHubUserApiError';
    this.status = status;
    this.operation = operation;
  }
}

export class GitHubUserAuthorizationError extends Error {
  constructor() {
    super('GitHub user authorization failed');
    this.name = 'GitHubUserAuthorizationError';
  }
}

function record(value: unknown, context: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Malformed GitHub ${context} response`);
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Malformed GitHub ${context} response`);
  return value;
}

function text(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Malformed GitHub ${context} response`);
  }
  return value;
}

function optionalText(value: unknown, context: string): string | null {
  if (value === null || value === undefined) return null;
  return text(value, context);
}

function positiveInteger(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || Number(value) <= 0) {
    throw new Error(`Malformed GitHub ${context} response`);
  }
  return Number(value);
}

function nonNegativeInteger(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new Error(`Malformed GitHub ${context} response`);
  }
  return Number(value);
}

function optionalDuration(value: unknown, context: string): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new Error(`Malformed GitHub ${context} response`);
  }
  return Number(value);
}

function requiredInput(value: string, context: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`${context} is required`);
  return trimmed;
}

function absoluteHttpUrl(value: string, context: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${context} must be an absolute HTTP(S) URL`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${context} must be an absolute HTTP(S) URL`);
  }
  return parsed.toString();
}

function providerBaseUrl(value: string, context: string): string {
  const parsed = new URL(absoluteHttpUrl(value, context));
  if (
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new Error(`${context} must not include credentials, query, or fragment`);
  }
  const loopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !loopback) {
    throw new Error(`${context} must use HTTPS unless it targets a loopback host`);
  }
  return parsed.toString();
}

function installationAccount(value: unknown): GitHubInstallationAccount {
  const item = record(value, 'installation account');
  return {
    id: positiveInteger(item.id, 'installation account id'),
    nodeId: text(item.node_id, 'installation account node id'),
    login: text(item.login, 'installation account login'),
    htmlUrl: optionalText(item.html_url, 'installation account html url'),
  };
}

function installation(value: unknown): GitHubUserInstallation {
  const item = record(value, 'user installation');
  const repositorySelection = text(item.repository_selection, 'repository selection');
  if (repositorySelection !== 'all' && repositorySelection !== 'selected') {
    throw new Error('Malformed GitHub repository selection response');
  }
  const rawPermissions = record(item.permissions ?? {}, 'installation permissions');
  const permissions: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(rawPermissions)) {
    permissions[key] = text(rawValue, `installation permission ${key}`);
  }
  return {
    id: positiveInteger(item.id, 'installation id'),
    account: installationAccount(item.account),
    repositorySelection,
    permissions,
    targetType: text(item.target_type, 'installation target type'),
    htmlUrl: text(item.html_url, 'installation html url'),
    suspendedAt: optionalText(item.suspended_at, 'installation suspended at'),
  };
}

function repositoryPermissions(value: unknown): GitHubUserRepositoryPermissions | null {
  if (value === null || value === undefined) return null;
  const item = record(value, 'repository permissions');
  const permissions: GitHubUserRepositoryPermissions = {};
  for (const key of ['admin', 'maintain', 'push', 'pull'] as const) {
    if (item[key] === undefined) continue;
    if (typeof item[key] !== 'boolean') {
      throw new Error(`Malformed GitHub repository ${key} permission response`);
    }
    permissions[key] = item[key];
  }
  return permissions;
}

function repository(value: unknown): GitHubUserRepository {
  const item = record(value, 'user repository');
  if (typeof item.private !== 'boolean') {
    throw new Error('Malformed GitHub repository visibility response');
  }
  return {
    id: positiveInteger(item.id, 'repository id'),
    nodeId: text(item.node_id, 'repository node id'),
    name: text(item.name, 'repository name'),
    fullName: text(item.full_name, 'repository full name'),
    owner: installationAccount(item.owner),
    private: item.private,
    htmlUrl: text(item.html_url, 'repository html url'),
    defaultBranch: text(item.default_branch, 'repository default branch'),
    permissions: repositoryPermissions(item.permissions),
  };
}

function authenticatedUser(value: unknown): GitHubAuthenticatedUser {
  const item = record(value, 'authenticated user');
  return {
    id: positiveInteger(item.id, 'authenticated user id'),
    nodeId: text(item.node_id, 'authenticated user node id'),
    login: text(item.login, 'authenticated user login'),
    name: optionalText(item.name, 'authenticated user name'),
    avatarUrl: text(item.avatar_url, 'authenticated user avatar url'),
    htmlUrl: text(item.html_url, 'authenticated user html url'),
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

export function createGitHubUserClient(options: GitHubUserClientOptions): GitHubUserClient {
  const clientId = requiredInput(options.clientId, 'GitHub client id');
  const clientSecret = requiredInput(options.clientSecret, 'GitHub client secret');
  const redirectUri = absoluteHttpUrl(options.redirectUri, 'GitHub redirect URI');
  const userAgent = requiredInput(options.userAgent, 'GitHub user agent');
  const apiBaseUrl = providerBaseUrl(options.apiBaseUrl ?? 'https://api.github.com', 'GitHub API base URL').replace(
    /\/$/,
    '',
  );
  const loginBaseUrl = providerBaseUrl(options.loginBaseUrl ?? 'https://github.com', 'GitHub login base URL').replace(
    /\/$/,
    '',
  );
  const apiOrigin = new URL(apiBaseUrl).origin;
  const apiPathPrefix = `${new URL(apiBaseUrl).pathname.replace(/\/$/, '')}/`;
  const apiVersion = options.apiVersion ?? DEFAULT_GITHUB_API_VERSION;
  const timeoutMs = options.requestTimeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('GitHub request timeout must be a positive integer');
  }
  const transport = options.transport ?? createFetchGitHubTransport();

  function validatedApiPageUrl(value: string): string {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error('Malformed GitHub pagination URL response');
    }
    if (parsed.origin !== apiOrigin || !parsed.pathname.startsWith(apiPathPrefix)) {
      throw new Error('Malformed GitHub pagination URL response');
    }
    return value;
  }

  async function send(
    request: {
      method: 'GET' | 'POST';
      url: string;
      operation: string;
      accept?: string;
      accessToken?: string;
      body?: string;
    },
    signal?: AbortSignal,
  ): Promise<GitHubHttpResponse> {
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('GitHub request timed out')), timeoutMs);
    try {
      const response = await transport({
        method: request.method,
        url: request.url,
        signal: controller.signal,
        headers: {
          Accept: request.accept ?? 'application/vnd.github+json',
          'User-Agent': userAgent,
          ...(request.accessToken === undefined
            ? {}
            : {
                Authorization: `Bearer ${requiredInput(request.accessToken, 'GitHub user access token')}`,
                'X-GitHub-Api-Version': apiVersion,
              }),
          ...(request.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(request.body === undefined ? {} : { body: request.body }),
      });
      if (response.status < 200 || response.status >= 300) {
        throw new GitHubUserApiError(response.status, request.operation);
      }
      return response;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  async function paginatedValues(
    accessToken: string,
    firstUrl: string,
    key: string,
    context: string,
    signal?: AbortSignal,
  ): Promise<unknown[]> {
    const values: unknown[] = [];
    let totalCount: number | null = null;
    let url: string | null = validatedApiPageUrl(firstUrl);
    let pages = 0;
    while (url) {
      pages += 1;
      if (pages > 100) throw new Error('GitHub user pagination exceeded 100 pages');
      const response = await send(
        { method: 'GET', url, operation: context, accessToken },
        signal,
      );
      const body = record(response.body, context);
      const pageTotal = nonNegativeInteger(body.total_count, `${context} total count`);
      if (totalCount === null) totalCount = pageTotal;
      else if (pageTotal !== totalCount) throw new Error(`Malformed GitHub ${context} pagination response`);
      values.push(...array(body[key], `${context} ${key}`));
      const next = nextLink(response.headers);
      url = next === null ? null : validatedApiPageUrl(next);
    }
    if (values.length !== totalCount) throw new Error(`Malformed GitHub ${context} count response`);
    return values;
  }

  return {
    authorizationUrl(state) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        state: requiredInput(state, 'GitHub authorization state'),
      });
      return `${loginBaseUrl}/login/oauth/authorize?${params.toString()}`;
    },

    async exchangeCode(code, signal) {
      const response = await send(
        {
          method: 'POST',
          url: `${loginBaseUrl}/login/oauth/access_token`,
          operation: 'user token exchange',
          accept: 'application/json',
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code: requiredInput(code, 'GitHub authorization code'),
            redirect_uri: redirectUri,
          }),
        },
        signal,
      );
      const body = record(response.body, 'user token');
      if (body.error !== undefined) {
        text(body.error, 'user authorization error');
        throw new GitHubUserAuthorizationError();
      }
      return {
        accessToken: text(body.access_token, 'user access token'),
        tokenType: text(body.token_type, 'user token type'),
        scope:
          body.scope === undefined || body.scope === ''
            ? []
            : text(body.scope, 'user token scope')
                .split(',')
                .map((scope) => scope.trim())
                .filter(Boolean),
        expiresInSeconds: optionalDuration(body.expires_in, 'user token expiry'),
        refreshToken: optionalText(body.refresh_token, 'user refresh token'),
        refreshTokenExpiresInSeconds: optionalDuration(
          body.refresh_token_expires_in,
          'user refresh token expiry',
        ),
      };
    },

    async getAuthenticatedUser(accessToken, signal) {
      const response = await send(
        {
          method: 'GET',
          url: `${apiBaseUrl}/user`,
          operation: 'authenticated user',
          accessToken,
        },
        signal,
      );
      return authenticatedUser(response.body);
    },

    async listInstallations(accessToken, signal) {
      const values = await paginatedValues(
        accessToken,
        `${apiBaseUrl}/user/installations?per_page=100`,
        'installations',
        'user installations',
        signal,
      );
      return values.map(installation);
    },

    async listInstallationRepositories(accessToken, selectedInstallation, signal) {
      const installationId = positiveInteger(selectedInstallation.id, 'installation id');
      const values = await paginatedValues(
        accessToken,
        `${apiBaseUrl}/user/installations/${installationId}/repositories?per_page=100`,
        'repositories',
        'user installation repositories',
        signal,
      );
      return values.map((value) => ({
        installationId,
        installationAccount: selectedInstallation.account,
        repository: repository(value),
      }));
    },
  };
}
