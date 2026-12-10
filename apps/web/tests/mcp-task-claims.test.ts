import { DomainError } from '@multiplayer/domain';
import { type AppContract, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { createTestApp, insertTestRow, testQuery } from '../../../packages/server/tests/helpers/test-app';

function transport(app: AppContract, saveApp = vi.fn(async () => {})) {
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp, resolveActor: async () => ({ id: 'owner' } as User) });
  return { saveApp, call: async (name: string, args: object) => {
    const response = await POST(new Request('https://tanduna.test/api/mcp', { method: 'POST', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'ordinary-claim', method: 'tools/call', params: { name, arguments: args } }) }));
    expect(response.status).toBe(200);
    return (await response.json()).result;
  } };
}

async function fixture() {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'owner', email: 'mcp-claims@local.test', username: 'mcpclaims', displayName: 'Claim fixture', password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'MCP claim fixture', slug: 'mcp-claim-fixture', tagline: 'Disposable ordinary fixture', descriptionMarkdown: 'Local only', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  const task = await app.createTask('owner', project.id, { title: 'Write a help paragraph', goal: 'Explain the contributor workflow', body: 'Write the agreed help paragraph.', acceptanceCriteria: ['The paragraph explains joining'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null });
  // This fixture exercises an existing legacy task, without inventing a provider review.
  await testQuery("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
  return { app, project, task };
}

/** A fake app's answer to the scope check every claim makes first. */
const getScopedTask = async () => ({ task: { id: 'task-1' } });
const scope = { projectSlug: 'project', questId: 'task-1' };

describe('ordinary MCP quest claim coordination', () => {
  it('advertises coordination writes and their actual retry behavior', () => {
    const claim = TANDUNA_MCP_TOOLS.find(tool => tool.name === 'tanduna.quests.claim')!;
    const release = TANDUNA_MCP_TOOLS.find(tool => tool.name === 'tanduna.quests.release')!;
    expect(claim.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true });
    expect(release.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
    expect(claim.inputSchema.required).toEqual(['projectSlug', 'questId']);
    expect(claim.description).toContain('does not execute work');
  });

  it('claims, retries and releases the saved task through the actual handler', async () => {
    const { app, task, project } = await fixture();
    const save = vi.fn(async () => {});
    const { call } = transport(app, save);
    const args = { projectSlug: project.slug, questId: task.id, note: 'Writing the help paragraph.' };
    const claimed = await call('tanduna.quests.claim', args);
    expect(claimed).toMatchObject({ isError: false, structuredContent: { quest: { id: task.id, status: 'CLAIMED', claim: { userId: 'owner', note: 'Writing the help paragraph.' } } } });
    expect(await call('tanduna.quests.claim', args)).toEqual(claimed);
    expect((await app.getScopedTask(project.slug, task.id, 'owner')).task.claim?.userId).toBe('owner');
    expect(await call('tanduna.quests.release', { questId: task.id })).toMatchObject({ isError: false, structuredContent: { quest: { id: task.id, status: 'READY', claim: null } } });
    const final = (await app.getScopedTask(project.slug, task.id, 'owner')).task;
    expect(final.claim).toBeNull();
    expect(final.fields).toEqual(task.fields);
  });

  it.each([123, 'x'.repeat(281)])('rejects an invalid optional note before a write: %s', async note => {
    const claimTask = vi.fn();
    const { call, saveApp } = transport({ claimTask, getScopedTask } as unknown as AppContract);
    expect(await call('tanduna.quests.claim', { ...scope, note })).toMatchObject({ isError: true });
    expect(claimTask).not.toHaveBeenCalled(); expect(saveApp).not.toHaveBeenCalled();
  });

  it('tells a claimant without a linked GitHub account to link it before the pull request', async () => {
    const { app, task, project } = await fixture();
    const args = { projectSlug: project.slug, questId: task.id, note: null };
    const first = await transport(app).call('tanduna.quests.claim', args);
    expect(first).toMatchObject({ isError: false, structuredContent: { githubAccount: null, nextStep: expect.stringContaining('/app/settings/profile') } });
    await insertTestRow('source_control_identities', { id: 'sci_owner', userId: 'owner', provider: 'github', providerUserId: '700', providerNodeId: 'U_700', login: 'owner-gh', createdAt: 1, refreshedAt: 1 });
    const linked = await transport(app).call('tanduna.quests.claim', args);
    expect(linked).toMatchObject({ isError: false, structuredContent: { githubAccount: { login: 'owner-gh' } } });
    expect((linked as { structuredContent: Record<string, unknown> }).structuredContent).not.toHaveProperty('nextStep');
  });

  it('saves no claim when the GitHub account lookup fails', async () => {
    const claimTask = vi.fn();
    const getSourceControlIdentity = vi.fn(async () => { throw new Error('lookup failed'); });
    const { call, saveApp } = transport({ claimTask, getSourceControlIdentity, getScopedTask } as unknown as AppContract);
    expect(await call('tanduna.quests.claim', { ...scope, note: null })).toMatchObject({ isError: true });
    expect(claimTask).not.toHaveBeenCalled(); expect(saveApp).not.toHaveBeenCalled();
  });

  it('accepts an empty optional note consistently with the declared schema', async () => {
    const { app, task, project } = await fixture();
    expect(await transport(app).call('tanduna.quests.claim', { projectSlug: project.slug, questId: task.id, note: '' })).toMatchObject({ isError: false, structuredContent: { quest: { claim: { note: null } } } });
  });

  it('returns an ordinary state conflict without reporting or saving success', async () => {
    const claimTask = vi.fn(async () => { throw new DomainError('INVALID_STATE', 'Task is already claimed'); });
    const { call, saveApp } = transport({ claimTask, getScopedTask, getSourceControlIdentity: vi.fn(async () => null) } as unknown as AppContract);
    const result = await call('tanduna.quests.claim', scope);
    expect(result).toMatchObject({ isError: true });
    expect(result.content[0].text).toContain('Task is already claimed'); expect(saveApp).not.toHaveBeenCalled();
  });

  it('preserves the existing minimal release receipt without forcing an additional task read', async () => {
    const receipt = { id: 'task-1', status: 'READY', claim: null, released: true };
    const releaseTaskClaim = vi.fn(async () => receipt);
    const { call, saveApp } = transport({ releaseTaskClaim } as unknown as AppContract);
    expect(await call('tanduna.quests.release', { questId: 'task-1' })).toMatchObject({ isError: false, structuredContent: { quest: receipt } });
    expect(releaseTaskClaim).toHaveBeenCalledExactlyOnceWith('owner', 'task-1'); expect(saveApp).toHaveBeenCalledOnce();
  });

  it('does not return success when persistence fails after a claim', async () => {
    const { app, task, project } = await fixture();
    const { call } = transport(app, vi.fn(async () => { throw Error('Fixture disk write failed'); }));
    expect(await call('tanduna.quests.claim', { projectSlug: project.slug, questId: task.id })).toMatchObject({ isError: true });
  });
});
