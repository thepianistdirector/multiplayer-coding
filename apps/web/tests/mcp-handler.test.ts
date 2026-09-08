import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import type { AppContract, User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import {
  createTandunaMcpHandlers,
  TANDUNA_MCP_PROTOCOL_VERSION,
} from '../lib/mcp-handler';
import { API_REQUEST_BODY_BYTES } from '../lib/request-body';

const actor = { id: 'usr_lucas', username: 'lucas-santana' } as User;

function request(body: unknown, headers: HeadersInit = {}): Request {
  return new Request('https://tanduna.example/api/mcp', {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer test-access-token',
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function fakeApp(methods: Record<string, unknown> = {}): AppContract {
  return methods as unknown as AppContract;
}

function setup(app: AppContract, resolvedActor: User | null = actor) {
  const saveApp = vi.fn().mockResolvedValue(undefined);
  const resolveActor = vi.fn().mockResolvedValue(resolvedActor);
  const handlers = createTandunaMcpHandlers({
    getApp: vi.fn().mockResolvedValue(app),
    saveApp,
    resolveActor,
  });
  return { ...handlers, saveApp, resolveActor };
}

async function responseBody(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

describe('Tanduna MCP Streamable HTTP handler', () => {
  it('authenticates initialize and negotiates the current protocol without a server session', async () => {
    const { POST, resolveActor } = setup(fakeApp());
    const response = await POST(request({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: TANDUNA_MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      },
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get('mcp-session-id')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await responseBody(response)).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: TANDUNA_MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'tanduna', version: '0.1.0' },
      },
    });
    expect(resolveActor).toHaveBeenCalledOnce();
  });

  it('offers the latest supported version when the client requests an unknown version', async () => {
    const { POST } = setup(fakeApp());
    const response = await POST(request({
      jsonrpc: '2.0', id: 'negotiate', method: 'initialize',
      params: {
        protocolVersion: '2099-01-01', capabilities: {},
        clientInfo: { name: 'future-client', version: '1.0.0' },
      },
    }));

    await expect(response.json()).resolves.toMatchObject({
      result: { protocolVersion: TANDUNA_MCP_PROTOCOL_VERSION },
    });
  });

  it('rejects malformed initialization parameters as a JSON-RPC parameter error', async () => {
    const { POST } = setup(fakeApp());
    const response = await POST(request({
      jsonrpc: '2.0', id: 'bad-init', method: 'initialize', params: { protocolVersion: '2025-11-25' },
    }));

    await expect(response.json()).resolves.toMatchObject({ error: { code: -32602 } });
  });

  it('requires a verified bearer actor for every protocol message', async () => {
    const { POST } = setup(fakeApp(), null);
    const response = await POST(request({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer realm="Tanduna MCP"');
    await expect(response.text()).resolves.toBe('');
  });

  it('returns bounded protocol errors for malformed and oversized authenticated bodies', async () => {
    const { POST } = setup(fakeApp());
    const headers = {
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer test-access-token',
      'content-type': 'application/json',
    };
    const malformed = await POST(
      new Request('https://tanduna.example/api/mcp', { method: 'POST', headers, body: '{' }),
    );
    expect(malformed.status).toBe(400);
    await expect(malformed.json()).resolves.toMatchObject({ error: { code: -32700 } });

    const oversized = await POST(
      new Request('https://tanduna.example/api/mcp', {
        method: 'POST',
        headers: { ...headers, 'content-length': '1' },
        body: new Uint8Array(API_REQUEST_BODY_BYTES + 1),
      }),
    );
    expect(oversized.status).toBe(413);
    await expect(oversized.json()).resolves.toMatchObject({ error: { code: -32000 } });
  });

  it('accepts initialized notifications with HTTP 202 and no body', async () => {
    const { POST } = setup(fakeApp());
    const response = await POST(request({ jsonrpc: '2.0', method: 'notifications/initialized' }));

    expect(response.status).toBe(202);
    await expect(response.text()).resolves.toBe('');
  });

  it('lists the explicit read and write tool surface with truthful annotations', async () => {
    const { POST } = setup(fakeApp());
    const response = await POST(request({ jsonrpc: '2.0', id: 'tools', method: 'tools/list', params: {} }));
    const body = await responseBody(response) as {
      result: { tools: Array<{ name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean } }> };
    };

    expect(body.result.tools.map((tool) => tool.name)).toEqual([
      'tanduna.task_questions.create',
      'tanduna.task_questions.get',
      'tanduna.task_questions.list',
      'tanduna.task_questions.history',
      'tanduna.task_questions.record_decision',
      'tanduna.projects.search',
      'tanduna.projects.get',
      'tanduna.tasks.list',
      'tanduna.tasks.get',
      'tanduna.tasks.get_requirements',
      'tanduna.tasks.set_requirements',
      'tanduna.tasks.set_model_requirement',
      'tanduna.tasks.brief',
      'tanduna.proposals.list',
      'tanduna.proposals.get',
      'tanduna.repositories.candidates',
      'tanduna.projects.create',
      'tanduna.projects.update_story',
      'tanduna.projects.join',
      'tanduna.channels.read',
      'tanduna.channels.post_message',
      'tanduna.proposals.create',
      'tanduna.proposals.open_vote',
      'tanduna.proposals.vote',
      'tanduna.tasks.create',
      'tanduna.tasks.claim',
      'tanduna.tasks.release',
      'tanduna.tasks.update',
      'tanduna.task_plans.get_draft',
      'tanduna.task_plans.save_draft',
      'tanduna.task_plans.submit_draft',
      'tanduna.task_plans.list_published',
    ]);
    for (const name of ['get', 'list', 'history'])
      expect(body.result.tools.find(tool => tool.name === `tanduna.task_questions.${name}`)?.annotations)
        .toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    for (const name of ['create', 'record_decision'])
      expect(body.result.tools.find(tool => tool.name === `tanduna.task_questions.${name}`)?.annotations)
        .toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: true });
    expect(body.result.tools.find((tool) => tool.name === 'tanduna.projects.search')?.annotations)
      .toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(body.result.tools.find((tool) => tool.name === 'tanduna.tasks.update')?.annotations)
      .toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  it('scopes discovery reads to the resolved actor and does not save', async () => {
    const searchProjects = vi.fn().mockResolvedValue([{ id: 'prj_1', slug: 'commonwild' }]);
    const app = fakeApp({ searchProjects });
    const { POST, saveApp } = setup(app);
    const response = await POST(request({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'tanduna.projects.search', arguments: { query: 'wild' } },
    }));

    expect(searchProjects).toHaveBeenCalledExactlyOnceWith(actor.id, 'wild');
    expect(saveApp).not.toHaveBeenCalled();
    expect(await responseBody(response)).toMatchObject({
      result: { isError: false, structuredContent: { projects: [{ slug: 'commonwild' }] } },
    });
  });

  it.each([{}, { query: '' }])('lists discovery for omitted or empty query: %j', async (argumentsValue) => {
    const searchProjects = vi.fn().mockResolvedValue([{ slug: 'commonwild' }]);
    const { POST } = setup(fakeApp({ searchProjects }));
    const response = await POST(request({
      jsonrpc: '2.0', id: 'empty-search', method: 'tools/call',
      params: { name: 'tanduna.projects.search', arguments: argumentsValue },
    }));
    expect(searchProjects).toHaveBeenCalledExactlyOnceWith(actor.id, '');
    await expect(response.json()).resolves.toMatchObject({
      result: { isError: false, structuredContent: { projects: [{ slug: 'commonwild' }] } },
    });
  });

  it('returns the exact saved task brief through the scoped AppContract read', async () => {
    const getTaskWorkBrief = vi.fn().mockResolvedValue({ filename: 'brief.md', markdown: '# Saved\n' });
    const { POST } = setup(fakeApp({ getTaskWorkBrief }));
    const response = await POST(request({
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: {
        name: 'tanduna.tasks.brief',
        arguments: { projectSlug: 'commonwild', taskId: 'tsk_1' },
      },
    }));

    expect(getTaskWorkBrief).toHaveBeenCalledExactlyOnceWith('commonwild', 'tsk_1', actor.id);
    expect(await responseBody(response)).toMatchObject({
      result: { structuredContent: { filename: 'brief.md', markdown: '# Saved\n' } },
    });
  });

  it('lists only projected actor-bound repository choices and tells an agent how to authorize missing choices', async () => {
    const listGitHubRepositoryCandidates = vi.fn().mockResolvedValue([{ id: 'choice', fullName: 'owner/repo', visibility: 'PRIVATE', installationAccountLogin: 'owner', expiresAt: 123, userId: 'hidden', installationId: 99 }]);
    const { POST, saveApp } = setup(fakeApp({ listGitHubRepositoryCandidates }));
    const call = () => POST(request({ jsonrpc: '2.0', id: 'choices', method: 'tools/call', params: { name: 'tanduna.repositories.candidates', arguments: {} } }));
    expect(await responseBody(await call())).toMatchObject({ result: { isError: false, structuredContent: { candidates: [{ id: 'choice', fullName: 'owner/repo', visibility: 'PRIVATE', installationAccount: 'owner', expiresAt: 123 }], projectCreationUrl: '/app/projects/new' } } });
    expect(listGitHubRepositoryCandidates).toHaveBeenCalledExactlyOnceWith(actor.id);
    expect(saveApp).not.toHaveBeenCalled();
    listGitHubRepositoryCandidates.mockResolvedValue([]);
    const missing = JSON.stringify(await responseBody(await call()));
    expect(missing).toContain('/app/projects/new');
    expect(missing).toContain('No repository choice is available');
  });

  it('awaits project creation, passes explicit null license metadata, then saves', async () => {
    const project = { id: 'prj_new', slug: 'new-project' };
    const createProjectWithRepository = vi.fn().mockResolvedValue({ project, repository: { id: 'repo_new', provider: 'github', providerRepositoryId: '42', fullName: 'owner/repo', htmlUrl: 'https://github.com/owner/repo', defaultBranch: 'main', visibility: 'PUBLIC', refreshedAt: 123 } });
    const app = fakeApp({ createProjectWithRepository });
    const { POST, saveApp } = setup(app);
    const response = await POST(request({
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: {
        name: 'tanduna.projects.create',
        arguments: {
          name: 'New project', slug: 'new-project', tagline: 'A useful thing.',
          descriptionMarkdown: '# New project\n\nA useful thing.', visibility: 'PUBLIC',
          kind: 'OPEN_SOURCE', licenseSpdx: null, organizationId: null, category: 'tools', repositoryCandidateId: 'choice',
        },
      },
    }));

    expect(createProjectWithRepository).toHaveBeenCalledExactlyOnceWith(actor.id, expect.objectContaining({
      project: expect.objectContaining({ slug: 'new-project', licenseSpdx: null, organizationId: null }),
      repositoryCandidateId: 'choice', orderedMediaIds: [],
    }));
    expect(saveApp).toHaveBeenCalledExactlyOnceWith(app);
    expect(await responseBody(response)).toMatchObject({
      result: { isError: false, structuredContent: { project } },
    });
  });

  it('scopes and posts an idempotent channel message before saving', async () => {
    const getScopedChannel = vi.fn().mockResolvedValue({ channel: { id: 'chn_1' } });
    const postMessage = vi.fn().mockResolvedValue({ id: 'msg_1', body: 'Hello' });
    const app = fakeApp({ getScopedChannel, postMessage });
    const { POST, saveApp } = setup(app);
    await POST(request({
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: {
        name: 'tanduna.channels.post_message',
        arguments: { projectSlug: 'commonwild', channelId: 'chn_1', body: 'Hello', nonce: 'client-1' },
      },
    }));

    expect(getScopedChannel).toHaveBeenCalledExactlyOnceWith('commonwild', 'chn_1', actor.id);
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(actor.id, 'chn_1', 'Hello', 'client-1');
    expect(saveApp).toHaveBeenCalledExactlyOnceWith(app);
  });

  it('creates discussion alternatives without inventing estimates or a recommendation', async () => {
    const getProjectBySlug = vi.fn().mockResolvedValue({ id: 'prj_1' });
    const createProposal = vi.fn().mockResolvedValue({ id: 'prp_1', status: 'DISCUSSION' });
    const app = fakeApp({ getProjectBySlug, createProposal });
    const { POST, saveApp } = setup(app);
    await POST(request({
      jsonrpc: '2.0', id: 6, method: 'tools/call',
      params: {
        name: 'tanduna.proposals.create',
        arguments: {
          projectSlug: 'commonwild', title: 'Choose a focus', body: 'Discuss the alternatives.',
          pollOptions: [
            { key: 'world', label: 'World', explanation: 'Improve the world.', risks: [] },
            { key: 'music', label: 'Music', explanation: 'Improve the score.', risks: ['Needs stems.'] },
          ],
        },
      },
    }));

    expect(createProposal).toHaveBeenCalledExactlyOnceWith(
      actor.id, 'prj_1', 'Choose a focus', 'Discuss the alternatives.',
      {
        options: [
          expect.objectContaining({ key: 'world', estimatedTokens: null, estimatedDeveloperMinutes: null }),
          expect.objectContaining({ key: 'music', estimatedTokens: null, estimatedDeveloperMinutes: null }),
        ],
        advisory: null,
      },
    );
    expect(saveApp).toHaveBeenCalledExactlyOnceWith(app);
  });

  it('scopes a vote to the named project and records the saved option key', async () => {
    const getScopedProposal = vi.fn().mockResolvedValue({ proposal: { id: 'prp_1' } });
    const vote = vi.fn().mockResolvedValue(undefined);
    const app = fakeApp({ getScopedProposal, vote });
    const { POST, saveApp } = setup(app);
    await POST(request({
      jsonrpc: '2.0', id: 7, method: 'tools/call',
      params: {
        name: 'tanduna.proposals.vote',
        arguments: { projectSlug: 'commonwild', proposalId: 'prp_1', optionKey: 'music' },
      },
    }));

    expect(getScopedProposal).toHaveBeenCalledExactlyOnceWith('commonwild', 'prp_1', actor.id);
    expect(vote).toHaveBeenCalledExactlyOnceWith(actor.id, 'prp_1', 'music');
    expect(saveApp).toHaveBeenCalledExactlyOnceWith(app);
  });

  it('replaces a scoped task with a complete revision and saves only after success', async () => {
    const fields: TaskRevisionFields = {
      title: 'Updated task', goal: 'Ship it', body: 'Do the work.', acceptanceCriteria: ['It works.'],
      repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [],
      networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
    };
    const getScopedTask = vi.fn().mockResolvedValue({ task: { id: 'tsk_1' } });
    const updateTask = vi.fn().mockResolvedValue({ id: 'tsk_1', revision: 2, fields });
    const app = fakeApp({ getScopedTask, updateTask });
    const { POST, saveApp } = setup(app);
    await POST(request({
      jsonrpc: '2.0', id: 8, method: 'tools/call',
      params: {
        name: 'tanduna.tasks.update',
        arguments: { projectSlug: 'commonwild', taskId: 'tsk_1', fields },
      },
    }));

    expect(getScopedTask).toHaveBeenCalledExactlyOnceWith('commonwild', 'tsk_1', actor.id);
    expect(updateTask).toHaveBeenCalledExactlyOnceWith(actor.id, 'tsk_1', fields);
    expect(saveApp).toHaveBeenCalledExactlyOnceWith(app);
  });

  it('returns tool execution failures without saving or reporting success', async () => {
    const createProjectWithRepository = vi.fn().mockRejectedValue(new DomainError('QUOTA_EXCEEDED', 'Limit reached'));
    const app = fakeApp({ createProjectWithRepository });
    const { POST, saveApp } = setup(app);
    const response = await POST(request({
      jsonrpc: '2.0', id: 9, method: 'tools/call',
      params: {
        name: 'tanduna.projects.create',
        arguments: {
          name: 'New project', slug: 'new-project', tagline: 'Useful.', descriptionMarkdown: 'Useful.',
          visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null, category: 'tools', repositoryCandidateId: 'choice',
        },
      },
    }));
    const body = await responseBody(response) as { result: { isError: boolean; content: Array<{ text: string }> } };

    expect(body.result.isError).toBe(true);
    expect(body.result.content[0]?.text).toContain('QUOTA_EXCEEDED: Limit reached');
    expect(saveApp).not.toHaveBeenCalled();
  });

  it('uses JSON-RPC protocol errors for unknown tools and unsupported versions', async () => {
    const { POST } = setup(fakeApp());
    const unknown = await POST(request({
      jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'tanduna.unknown', arguments: {} },
    }));
    await expect(unknown.json()).resolves.toMatchObject({ error: { code: -32602 } });

    const unsupported = await POST(request(
      { jsonrpc: '2.0', id: 11, method: 'tools/list' },
      { 'mcp-protocol-version': '2099-01-01' },
    ));
    expect(unsupported.status).toBe(400);
    await expect(unsupported.json()).resolves.toMatchObject({ error: { code: -32600 } });
  });

  it('rejects a cross-origin HTTP request before loading or dispatching tools', async () => {
    const app = fakeApp({ searchProjects: vi.fn() });
    const { POST, resolveActor } = setup(app);
    const response = await POST(request(
      { jsonrpc: '2.0', id: 12, method: 'tools/list' },
      { origin: 'https://unrelated.example' },
    ));

    expect(response.status).toBe(403);
    expect(resolveActor).not.toHaveBeenCalled();
  });

  it('rejects cross-origin GET and otherwise advertises POST as the only transport method', async () => {
    const { GET } = setup(fakeApp());
    const rejected = await GET(new Request('https://tanduna.example/api/mcp', {
      headers: { origin: 'https://unrelated.example' },
    }));
    expect(rejected.status).toBe(403);

    const unsupported = await GET(new Request('https://tanduna.example/api/mcp'));
    expect(unsupported.status).toBe(405);
    expect(unsupported.headers.get('allow')).toBe('POST');
  });
});
