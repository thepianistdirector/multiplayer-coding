import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { type AppContract, type User } from '@multiplayer/server';
import { connectTestRepository, countRows, createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { callTandunaMcpTool, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

// A quest whose repository is not the project's Tanduna connection can never pass the Gauntlet,
// so no MCP call may put one on the board.
const fields = (repositoryId: string | null) => ({
  title: 'Parse empty files', goal: 'An empty file parses.', body: 'Saved instructions.',
  acceptanceCriteria: ['An empty file returns an empty document'], repositoryId, baseSha: null,
  allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'], networkPolicy: 'none' as const,
  secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
});

async function fixture() {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'owner', email: 'owner@publish.test', username: 'publish_owner', displayName: 'Owner', password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'Parser', slug: 'parser', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: vi.fn(async () => {}), resolveActor: async () => ({ id: 'owner' }) as User });
  const call = async (name: string, args: object) => {
    const response = await POST(new Request('https://tanduna.test/api/mcp', {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'publish', method: 'tools/call', params: { name, arguments: args } }),
    }));
    return (await response.json()).result;
  };
  const board = async () => (await call('tanduna.quests.list', {})).structuredContent.quests.map((quest: { id: string }) => quest.id);
  return { app, project, call, board };
}

function description(schema: unknown, ...keys: string[]): string {
  let node = schema as { properties?: Record<string, unknown>; description?: string };
  for (const key of keys) node = node.properties![key] as typeof node;
  return node.description ?? '';
}

describe('MCP publishes a quest only with the project\'s connected repository', () => {
  it('refuses to create and publish while no repository is connected, and saves no quest', async () => {
    const { call, board } = await fixture();
    const refused = await call('tanduna.quests.create', { projectSlug: 'parser', fields: fields(null), publish: true });
    expect(refused).toMatchObject({ isError: true, structuredContent: { error: { code: 'INVALID_STATE' } } });
    expect(refused.content[0].text).toMatch(/connect a GitHub repository/i);
    expect(refused.content[0].text).toMatch(/draft/i);
    expect(await countRows('tasks')).toBe(0);
    expect(await board()).toEqual([]);
  });

  it('keeps a draft saveable with no repository, refuses its publication, then publishes it once one is connected', async () => {
    const { project, call, board } = await fixture();
    const draft = await call('tanduna.quests.create', { projectSlug: 'parser', fields: fields(null) });
    expect(draft).toMatchObject({ isError: false, structuredContent: { quest: { fields: { repositoryId: null } } } });
    const questId = draft.structuredContent.quest.id as string;

    const refused = await call('tanduna.quests.update', { projectSlug: 'parser', questId, publish: true });
    expect(refused).toMatchObject({ isError: true, structuredContent: { error: { code: 'INVALID_STATE' } } });
    expect(await board()).toEqual([]);
    expect((await call('tanduna.quests.get', { projectSlug: 'parser', questId })).structuredContent.quest).toMatchObject({ revision: 1, fields: { repositoryId: null } });

    const connectionId = await connectTestRepository(project.id, 'owner');
    expect((await call('tanduna.projects.get', { projectSlug: 'parser' })).structuredContent.repository.connectionId).toBe(connectionId);
    const published = await call('tanduna.quests.update', { projectSlug: 'parser', questId, publish: true });
    expect(published).toMatchObject({ isError: false, structuredContent: { quest: { id: questId, fields: { repositoryId: connectionId } } } });
    expect(await board()).toEqual([questId]);
  });

  it('names the connected repository on a quest created and published with repositoryId null', async () => {
    const { project, call, board } = await fixture();
    const connectionId = await connectTestRepository(project.id, 'owner');
    const created = await call('tanduna.quests.create', { projectSlug: 'parser', fields: fields(null), publish: true });
    expect(created).toMatchObject({ isError: false, structuredContent: { quest: { fields: { repositoryId: connectionId } } } });
    expect(await board()).toEqual([created.structuredContent.quest.id]);
  });

  it('refuses a GitHub repository ID in fields.repositoryId and says where the right value comes from', async () => {
    const { project, call, board } = await fixture();
    await connectTestRepository(project.id, 'owner');
    const refused = await call('tanduna.quests.create', { projectSlug: 'parser', fields: fields('123456789'), publish: true });
    expect(refused).toMatchObject({
      isError: true,
      structuredContent: { error: { code: 'INVALID_INPUT', argument: 'fields.repositoryId', nextTool: 'tanduna.projects.get' } },
    });
    expect(refused.content[0].text).toContain('repository.connectionId');
    expect(await countRows('tasks')).toBe(0);
    expect(await board()).toEqual([]);
  });

  it('returns the connection ID from tanduna.projects.create under the name tanduna.projects.get uses', async () => {
    const repository = {
      id: 'repo_new', projectId: 'prj_new', provider: 'github', providerRepositoryId: '42', fullName: 'owner/repo',
      htmlUrl: 'https://github.com/owner/repo', defaultBranch: 'main', visibility: 'PUBLIC', refreshedAt: 123,
    };
    const createProjectWithRepository = vi.fn().mockResolvedValue({ project: { id: 'prj_new', slug: 'new-project' }, repository });
    const result = await callTandunaMcpTool('tanduna.projects.create', {
      name: 'New project', projectSlug: 'new-project', tagline: 'A useful thing.', descriptionMarkdown: 'A useful thing.',
      visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null, category: 'tools', repositoryCandidateId: 'choice',
    }, { app: { createProjectWithRepository } as unknown as AppContract, actorId: 'owner', saveApp: vi.fn() });
    expect(result?.isError).toBe(false);
    const returned = (result?.structuredContent as { repository: Record<string, unknown> }).repository;
    expect(returned).toEqual({
      connectionId: 'repo_new', provider: 'github', providerRepositoryId: '42', fullName: 'owner/repo',
      htmlUrl: 'https://github.com/owner/repo', defaultBranch: 'main', visibility: 'PUBLIC', refreshedAt: 123,
    });
    // GitHub's numeric ID under the name of the quest field sent agents to publish quests no pull request could pass.
    expect(returned).not.toHaveProperty('repositoryId');
  });

  it('says in the schema what publication needs and what the Gauntlet does not cover', () => {
    const tool = (name: string) => TANDUNA_MCP_TOOLS.find((entry) => entry.name === name)!;
    const create = tool('tanduna.quests.create');
    const repositoryId = description(create.inputSchema, 'fields', 'repositoryId');
    expect(repositoryId).toContain('repository.connectionId');
    expect(repositoryId).toContain('tanduna.projects.get');
    expect(repositoryId).toMatch(/never a GitHub repository ID/i);
    for (const name of ['tanduna.quests.create', 'tanduna.quests.update']) {
      expect(tool(name).description).toMatch(/connected repository/i);
    }
    expect(tool('tanduna.projects.create').description).toContain('repository.connectionId');
    expect(description(tool('tanduna.projects.create').inputSchema, 'visibility')).toMatch(/Gauntlet only confirms quests of PUBLIC projects/);
  });

  it('documents the repository rule and the limits of unlisted and private projects', () => {
    const guide = readFileSync(path.resolve(__dirname, '../../../docs/product/tanduna-mcp.md'), 'utf8');
    const publishing = guide.slice(guide.indexOf('## Publishing quests'), guide.indexOf('## Gauntlet size budget'));
    expect(publishing).toContain('repository.connectionId');
    expect(publishing).toMatch(/no repository is connected/i);
    expect(publishing).toMatch(/unlisted or private/i);
  });
});
