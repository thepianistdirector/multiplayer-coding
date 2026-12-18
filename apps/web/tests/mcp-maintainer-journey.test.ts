import { type AppContract, type ProjectRepositoryConnection, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { connectTestRepository, createTestApp, insertTestRow } from '../../../packages/server/tests/helpers/test-app';

// The maintainer's road from saved quests to published quests, through MCP alone: find the connected
// repository, publish a quest, and set Gauntlet rules.
function transport(app: AppContract) {
  const { POST } = createTandunaMcpHandlers({
    getApp: async () => app,
    saveApp: vi.fn(async () => {}),
    resolveActor: async () => ({ id: 'owner' }) as User,
  });
  return async (name: string, args: object) => {
    const response = await POST(
      new Request('https://tanduna.test/api/mcp', {
        method: 'POST',
        headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'journey', method: 'tools/call', params: { name, arguments: args } }),
      }),
    );
    expect(response.status).toBe(200);
    return (await response.json()).result;
  };
}

async function fixture() {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'owner', email: 'journey@local.test', username: 'journey', displayName: 'Owner', password: 'password123' });
  const project = await app.createSeedProject('owner', {
    name: 'Journey', slug: 'journey', tagline: 'Fixture', descriptionMarkdown: 'Fixture only', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
  });
  const task = await app.createTask('owner', project.id, {
    title: 'First quest', goal: 'Explain the work', body: 'Saved instructions', acceptanceCriteria: ['Clear'],
    repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [],
    networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
  });
  return { app, project, task, call: transport(app) };
}

describe('MCP covers the maintainer journey to published quests', () => {
  it('returns the connected repository with the connection ID tasks use', async () => {
    const { app, project, call } = await fixture();
    expect((await call('tanduna.projects.get', { projectSlug: 'journey' })).structuredContent.repository).toBeNull();
    const connection: ProjectRepositoryConnection = {
      id: 'repo_journey', projectId: project.id, provider: 'github', installationId: 1, providerRepositoryId: '123',
      repositoryNodeId: 'R_1', ownerProviderId: '7', ownerNodeId: 'U_7', ownerLogin: 'octo', name: 'journey',
      fullName: 'octo/journey', htmlUrl: 'https://github.com/octo/journey', defaultBranch: 'main', visibility: 'PUBLIC',
      licenseKey: 'mit', licenseName: 'MIT', licenseSpdx: 'MIT', licenseHtmlUrl: null, licensePath: 'LICENSE',
      connectedByUserId: 'owner', createdAt: 1, refreshedAt: 1,
    };
    await insertTestRow('repositories', connection);
    expect((await call('tanduna.projects.get', { projectSlug: 'journey' })).structuredContent.repository).toEqual({
      connectionId: 'repo_journey', fullName: 'octo/journey', htmlUrl: 'https://github.com/octo/journey', defaultBranch: 'main', visibility: 'PUBLIC',
    });
  });

  it('publishes a saved draft in one call', async () => {
    const { app, project, task, call } = await fixture();
    await connectTestRepository(project.id, 'owner');
    expect(await call('tanduna.quests.update', { projectSlug: 'journey', questId: task.id, publish: true })).toMatchObject({ isError: false, structuredContent: { quest: { id: task.id, status: 'READY' } } });
    const quest = (await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.find((item) => item.task.id === task.id);
    expect(quest?.task.publication?.state).toBe('PUBLISHED');
  });

  it('reads, sets and resets a quest\'s Gauntlet rules', async () => {
    const { task, call } = await fixture();
    const scoped = { projectSlug: 'journey', questId: task.id };
    expect((await call('tanduna.quests.get', scoped)).isError).toBe(false);
    const set = await call('tanduna.quests.update', { ...scoped, gauntlet: { sizeClass: 'S', maxChangedLines: 120 } });
    expect(set).toMatchObject({ isError: false, structuredContent: { gauntlet: { settings: { sizeClass: 'S', maxChangedLines: 120 } } } });
    const classDefault = await call('tanduna.quests.update', { ...scoped, gauntlet: { sizeClass: 'M' } });
    expect(classDefault).toMatchObject({ isError: false, structuredContent: { gauntlet: { settings: { sizeClass: 'M', maxChangedLines: null } } } });
    for (const settings of [{ sizeClass: 'XL', maxChangedLines: null }, { sizeClass: 'S', maxChangedLines: 20_001 }, { sizeClass: 'S', maxChangedLines: 900 }]) {
      expect((await call('tanduna.quests.update', { ...scoped, gauntlet: settings })).isError).toBe(true);
    }
    // A budget above the size class carries its reason.
    const raised = await call('tanduna.quests.update', { ...scoped, gauntlet: { sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Migration plus UI' } });
    expect(raised).toMatchObject({ isError: false, structuredContent: { gauntlet: { budget: 900, settings: { budgetReason: 'Migration plus UI' } } } });
    const reset = await call('tanduna.quests.update', { ...scoped, gauntlet: null });
    expect(reset.isError).toBe(false);
    expect(reset.structuredContent.gauntlet.settings).not.toEqual({ sizeClass: 'S', maxChangedLines: 120 });
  });
});
