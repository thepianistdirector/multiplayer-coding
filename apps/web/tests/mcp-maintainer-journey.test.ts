import { type AppContract, type ProjectRepositoryConnection, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { createTestApp, insertTestRow } from '../../../packages/server/tests/helpers/test-app';

// The maintainer's road from saved quests to published quests, through MCP alone: find the connected
// repository, read and run the plan's review, record the option decision, and set Gauntlet rules.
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

  it('reads a submitted plan and reports a disabled reviewer without inventing a pass', async () => {
    const { app, project, task, call } = await fixture();
    const poll = await app.createProposal('owner', project.id, 'Publish wave one', 'Saved poll content');
    const scoped = { projectSlug: 'journey', proposalId: poll.id };
    const plan = { optionKey: 'yes', waves: [{ name: 'Foundation', taskIds: [task.id] }], unassignedTaskIds: [], dependencies: [] };
    expect((await call('tanduna.task_plans.save_draft', { ...scoped, expectedRevision: null, plan })).isError).toBe(false);
    const submitted = await call('tanduna.task_plans.submit_draft', { ...scoped, expectedDraftRevision: 1 });
    const publicationId = submitted.structuredContent.publication.id;
    const saved = () => app.getTaskPublication('journey', publicationId, 'owner');

    const read = await call('tanduna.task_publications.get', { projectSlug: 'journey', publicationId });
    expect(read).toMatchObject({ isError: false, structuredContent: { publication: { id: publicationId, status: 'SUBMITTED', review: { status: 'PENDING' } } } });
    const review = await call('tanduna.task_publications.review', { projectSlug: 'journey', publicationId });
    expect(review.isError).toBe(true);
    expect(review.content[0].text).toContain('Review is not activated yet');
    expect((await saved()).review.status).toBe('PENDING');

    // Without a passing review neither the vote nor the decision can publish the plan.
    const vote = await call('tanduna.proposals.open_vote', scoped);
    expect(vote.isError).toBe(true);
    expect(vote.content[0].text).toContain('needs an actual passed review');
    const early = await call('tanduna.proposals.decide', { ...scoped, approved: true, approvedOptionKey: 'yes' });
    expect(early.isError).toBe(true);
    expect((await saved()).status).not.toBe('PUBLISHED');
  });

  it('records a maintainer decision on a voting poll and rejects a non-boolean approval', async () => {
    const { app, project, call } = await fixture();
    const poll = await app.createProposal('owner', project.id, 'Adopt the roadmap', 'Saved poll content');
    const scoped = { projectSlug: 'journey', proposalId: poll.id };
    expect((await call('tanduna.proposals.open_vote', scoped)).isError).toBe(false);
    const notBoolean = await call('tanduna.proposals.decide', { ...scoped, approved: 'yes', approvedOptionKey: 'yes' });
    expect(notBoolean.isError).toBe(true);
    const decided = await call('tanduna.proposals.decide', { ...scoped, approved: true, approvedOptionKey: 'yes' });
    expect(decided).toMatchObject({ isError: false, structuredContent: { proposal: { id: poll.id, status: 'DECIDED_APPROVED', approvedOptionKey: 'yes' } } });
  });

  it('reads, sets and resets a quest\'s Gauntlet rules', async () => {
    const { task, call } = await fixture();
    const scoped = { projectSlug: 'journey', taskId: task.id };
    expect((await call('tanduna.tasks.get_gauntlet', scoped)).isError).toBe(false);
    const set = await call('tanduna.tasks.set_gauntlet', { ...scoped, settings: { sizeClass: 'S', maxChangedLines: 120 } });
    expect(set).toMatchObject({ isError: false, structuredContent: { gauntlet: { settings: { sizeClass: 'S', maxChangedLines: 120 } } } });
    const classDefault = await call('tanduna.tasks.set_gauntlet', { ...scoped, settings: { sizeClass: 'M' } });
    expect(classDefault).toMatchObject({ isError: false, structuredContent: { gauntlet: { settings: { sizeClass: 'M', maxChangedLines: null } } } });
    for (const settings of [{ sizeClass: 'XL', maxChangedLines: null }, { sizeClass: 'S', maxChangedLines: 20_001 }, { sizeClass: 'S', maxChangedLines: 900 }]) {
      expect((await call('tanduna.tasks.set_gauntlet', { ...scoped, settings })).isError).toBe(true);
    }
    // A budget above the size class is how plan review accepts a bigger quest: it carries its reason.
    const raised = await call('tanduna.tasks.set_gauntlet', { ...scoped, settings: { sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Migration plus UI' } });
    expect(raised).toMatchObject({ isError: false, structuredContent: { gauntlet: { budget: 900, settings: { budgetReason: 'Migration plus UI' } } } });
    const reset = await call('tanduna.tasks.set_gauntlet', { ...scoped, settings: null });
    expect(reset.isError).toBe(false);
    expect(reset.structuredContent.gauntlet.settings).not.toEqual({ sizeClass: 'S', maxChangedLines: 120 });
  });
});
