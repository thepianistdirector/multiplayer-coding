import {
  createGitHubAppClient,
  DEFAULT_GITHUB_API_VERSION,
  type GitHubAppClientOptions,
  type GitHubHttpTransport,
} from './app-client.js';

export const FEEDBACK_REPOSITORY = 'thepianistdirector/multiplayer-coding';
const API = `https://api.github.com/repos/${FEEDBACK_REPOSITORY}`;
const MAX_RESPONSE_BYTES = 1024 * 1024;
export interface FeedbackIssueInput {
  nonce: string;
  message: string;
  email: string | null;
}
export interface FeedbackIssueReceipt {
  id: string;
  number: number;
}
export class FeedbackIssueNotSent extends Error {
  constructor() {
    super('Feedback could not be sent');
    this.name = 'FeedbackIssueNotSent';
  }
}
export interface FeedbackIssueClient {
  binding: string;
  create(input: FeedbackIssueInput): Promise<FeedbackIssueReceipt>;
  find(input: FeedbackIssueInput): Promise<FeedbackIssueReceipt | null>;
}
export interface FeedbackIssueOptions extends Omit<GitHubAppClientOptions, 'apiBaseUrl'> {
  installationId: number;
  repositoryId: number;
  botUserId: number;
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid feedback provider response');
  return value as Record<string, unknown>;
}
function positive(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}
function marker(nonce: string): string {
  return `<!-- tanduna-feedback:${nonce} -->`;
}
export function feedbackIssueBody(input: FeedbackIssueInput): string {
  const content = `${input.message}${input.email === null ? '' : `\n\nReply address (unverified): ${input.email}`}`;
  const longest = Math.max(2, ...(content.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `Website feedback\n\n${fence}text\n${content}\n${fence}\n\n${marker(input.nonce)}`;
}
function receipt(
  value: unknown,
  options: FeedbackIssueOptions,
  body: string,
): FeedbackIssueReceipt {
  const item = record(value);
  const user = record(item.user);
  if (
    !positive(item.id) ||
    !positive(item.number) ||
    item.pull_request !== undefined ||
    item.repository_url !== API ||
    item.html_url !== `https://github.com/${FEEDBACK_REPOSITORY}/issues/${item.number}` ||
    item.body !== body ||
    user.id !== options.botUserId ||
    user.type !== 'Bot'
  )
    throw new Error('Unconfirmed feedback issue');
  return { id: String(item.id), number: item.number };
}
/** A bounded transport with redirects disabled; credentials never follow a provider redirect. */
function boundedTransport(): GitHubHttpTransport {
  return async (request) => {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body === undefined ? {} : { body: request.body }),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
      redirect: 'manual', // Workers reject 'error'; callers accept only the expected status
      credentials: 'omit',
    });
    if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES)
      throw new Error('Feedback response too large');
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      if (reader)
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > MAX_RESPONSE_BYTES) {
            await reader.cancel();
            throw new Error('Feedback response too large');
          }
          chunks.push(part.value);
        }
    } finally {
      reader?.releaseLock();
    }
    const bytes = Buffer.concat(chunks);
    return {
      status: response.status,
      body: bytes.length ? (JSON.parse(bytes.toString('utf8')) as unknown) : null,
    };
  };
}
export function createFeedbackIssueClient(options: FeedbackIssueOptions): FeedbackIssueClient {
  if (![options.installationId, options.repositoryId, options.botUserId].every(positive))
    throw new Error('Invalid feedback target configuration');
  const transport = options.transport ?? boundedTransport();
  const app = createGitHubAppClient({
    ...options,
    apiBaseUrl: 'https://api.github.com',
    transport,
  });
  const timeout = options.requestTimeoutMs ?? 10_000;
  async function send(method: 'GET' | 'POST', url: string, token: string, body?: unknown) {
    return transport({
      method,
      url,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': options.userAgent,
        'X-GitHub-Api-Version': options.apiVersion ?? DEFAULT_GITHUB_API_VERSION,
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeout),
    });
  }
  async function verifiedToken(): Promise<string> {
    const installation = await app.createInstallationToken(
      options.installationId,
      [options.repositoryId],
      { issues: 'write' },
    );
    if (
      installation.permissions.issues !== 'write' ||
      Object.entries(installation.permissions).some(
        ([name, value]) => name !== 'issues' && !(name === 'metadata' && value === 'read'),
      )
    )
      throw new FeedbackIssueNotSent();
    const response = await send('GET', API, installation.token);
    const repo = record(response.body);
    if (
      response.status !== 200 ||
      repo.id !== options.repositoryId ||
      repo.full_name !== FEEDBACK_REPOSITORY ||
      repo.private !== true ||
      repo.has_issues !== true ||
      repo.archived === true ||
      repo.disabled === true
    )
      throw new FeedbackIssueNotSent();
    return installation.token;
  }
  return {
    binding: `github:${FEEDBACK_REPOSITORY}:${options.repositoryId}:${options.installationId}:${options.botUserId}`,
    async create(input) {
      let token: string;
      try {
        token = await verifiedToken();
      } catch {
        throw new FeedbackIssueNotSent();
      }
      const body = feedbackIssueBody(input);
      // From this point a transport failure may follow a successful remote write. Never retry here.
      const response = await send('POST', `${API}/issues`, token, {
        title: 'Website feedback',
        body,
      });
      if ([400, 401, 403, 404, 410, 422].includes(response.status))
        throw new FeedbackIssueNotSent();
      if (response.status !== 201) throw new Error('Feedback outcome is unconfirmed');
      return receipt(response.body, options, body);
    },
    async find(input) {
      const token = await verifiedToken();
      const body = feedbackIssueBody(input);
      for (let page = 1; page <= 3; page += 1) {
        const response = await send(
          'GET',
          `${API}/issues?state=all&sort=created&direction=desc&per_page=30&page=${page}`,
          token,
        );
        if (response.status !== 200 || !Array.isArray(response.body) || response.body.length > 30)
          throw new Error('Feedback lookup is unavailable');
        for (const value of response.body) {
          const item = record(value);
          if (item.body === body && item.pull_request === undefined) {
            try {
              return receipt(item, options, body);
            } catch {
              /* An unrelated issue cannot confirm this receipt. */
            }
          }
        }
        if (response.body.length < 30) break;
      }
      // Bounded absence never authorizes another issue POST.
      return null;
    },
  };
}
