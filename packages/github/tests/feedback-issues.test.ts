import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createFeedbackIssueClient,
  feedbackIssueBody,
  FeedbackIssueNotSent,
  FEEDBACK_REPOSITORY,
} from '../src/feedback-issues.js';
import type { GitHubHttpRequest, GitHubHttpTransport } from '../src/app-client.js';

const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ format: 'pem', type: 'pkcs8' })
  .toString();
const input = {
  nonce: randomUUID(),
  message: 'Exact\r\ntext ``` @someone <script>',
  email: 'reply@example.invalid',
};
const api = `https://api.github.com/repos/${FEEDBACK_REPOSITORY}`;
function setup(
  over: {
    repo?: Record<string, unknown>;
    permissions?: Record<string, string>;
    issue?: Record<string, unknown>;
    status?: number;
    lost?: boolean;
    list?: unknown[];
  } = {},
) {
  const calls: GitHubHttpRequest[] = [];
  const issue = {
    id: 123,
    number: 4,
    body: feedbackIssueBody(input),
    repository_url: api,
    html_url: `https://github.com/${FEEDBACK_REPOSITORY}/issues/4`,
    user: { id: 7, type: 'Bot' },
    ...over.issue,
  };
  const transport: GitHubHttpTransport = async (request) => {
    calls.push(request);
    if (request.url.endsWith('/access_tokens'))
      return {
        status: 201,
        body: {
          token: 'synthetic-installation-token',
          expires_at: '2099-01-01',
          repository_selection: 'selected',
          permissions: over.permissions ?? { issues: 'write' },
        },
      };
    if (request.url === api)
      return {
        status: 200,
        body: {
          id: 42,
          full_name: FEEDBACK_REPOSITORY,
          private: true,
          has_issues: true,
          archived: false,
          ...over.repo,
        },
      };
    if (request.method === 'POST') {
      if (over.lost) throw new Error('synthetic lost response');
      return { status: over.status ?? 201, body: issue };
    }
    return { status: 200, body: over.list ?? [issue] };
  };
  return {
    calls,
    client: createFeedbackIssueClient({
      appId: 1,
      privateKey,
      userAgent: 'synthetic-test',
      installationId: 5,
      repositoryId: 42,
      botUserId: 7,
      transport,
    }),
  };
}
describe('fixed private feedback issue adapter', () => {
  it('scopes token permissions/repository, validates target and confirms actual issue', async () => {
    const { client, calls } = setup();
    expect(await client.create(input)).toEqual({ id: '123', number: 4 });
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      repository_ids: [42],
      permissions: { issues: 'write' },
    });
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['POST', 'https://api.github.com/app/installations/5/access_tokens'],
      ['GET', api],
      ['POST', `${api}/issues`],
    ]);
    expect(JSON.parse(calls[2]!.body!)).toEqual({
      title: 'Website feedback',
      body: feedbackIssueBody(input),
    });
    expect(feedbackIssueBody(input)).toContain('````text\nExact\r\ntext ``` @someone <script>');
    expect(calls[2]!.headers.Authorization).toBe('Bearer synthetic-installation-token');
  });
  it.each([
    { private: false },
    { id: 43 },
    { full_name: 'other/repo' },
    { has_issues: false },
    { archived: true },
    { disabled: true },
  ])('rejects incompatible repository before issue POST: %j', async (repo) => {
    const { client, calls } = setup({ repo });
    await expect(client.create(input)).rejects.toBeInstanceOf(FeedbackIssueNotSent);
    expect(calls.some((call) => call.url === `${api}/issues`)).toBe(false);
  });
  it('rejects a returned token with unexpectedly broader permissions', async () => {
    const { client, calls } = setup({ permissions: { issues: 'write', contents: 'write' } });
    await expect(client.create(input)).rejects.toBeInstanceOf(FeedbackIssueNotSent);
    expect(calls).toHaveLength(1);
  });
  it('does not exchange read-only rights for an issue POST', async () => {
    const { client, calls } = setup({ permissions: { issues: 'read' } });
    await expect(client.create(input)).rejects.toBeInstanceOf(FeedbackIssueNotSent);
    expect(calls).toHaveLength(1);
  });
  it('keeps timeout/5xx/malformed post confirmation ambiguous and never retries', async () => {
    for (const over of [
      { lost: true },
      { status: 503 },
      { issue: { user: { id: 9, type: 'User' } } },
      { issue: { repository_url: 'https://api.github.com/repos/other/repo' } },
    ]) {
      const { client, calls } = setup(over);
      await expect(client.create(input)).rejects.not.toBeInstanceOf(FeedbackIssueNotSent);
      expect(calls.filter((call) => call.url === `${api}/issues`)).toHaveLength(1);
    }
  });
  it('classifies explicit issue rejection as not sent', async () => {
    const { client } = setup({ status: 422 });
    await expect(client.create(input)).rejects.toBeInstanceOf(FeedbackIssueNotSent);
  });
  it('reconciles closed exact bot-authored issue, not another author/body/repository', async () => {
    expect(await setup({ issue: { state: 'closed' } }).client.find(input)).toEqual({
      id: '123',
      number: 4,
    });
    for (const issue of [
      { body: 'different' },
      { user: { id: 9, type: 'Bot' } },
      { pull_request: {} },
      { repository_url: 'elsewhere' },
    ]) {
      expect(await setup({ issue }).client.find(input)).toBeNull();
    }
  });
  it('bounds reconciliation to three pages and never converts absence into another POST', async () => {
    const { client, calls } = setup({
      list: Array.from({ length: 30 }, () => ({ body: 'other' })),
    });
    expect(await client.find(input)).toBeNull();
    expect(calls.filter((call) => call.url.includes('/issues?'))).toHaveLength(3);
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1); // Token exchange only.
  });
});

// Exercise the default fetch path without network access, not only the injected adapter transport.
describe('feedback HTTP bounds', () => {
  it('uses only canonical GitHub URLs, omitted cookies and refused redirects; bounds decoded response', async () => {
    const { vi } = await import('vitest');
    const fetch = vi.spyOn(globalThis, 'fetch');
    fetch.mockImplementation(async (url, init) => {
      expect(String(url).startsWith('https://api.github.com/')).toBe(true);
      expect(init?.redirect).toBe('error');
      expect(init?.credentials).toBe('omit');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(new Uint8Array(1024 * 1024 + 1));
    });
    try {
      const client = createFeedbackIssueClient({
        appId: 1,
        privateKey,
        userAgent: 'test',
        installationId: 5,
        repositoryId: 42,
        botUserId: 7,
      });
      await expect(client.create(input)).rejects.toBeInstanceOf(FeedbackIssueNotSent);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      fetch.mockRestore();
    }
  });
});
