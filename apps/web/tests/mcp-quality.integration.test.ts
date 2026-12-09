import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type AppContract, type User } from '@multiplayer/server';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS, type McpToolResult } from '../lib/mcp-tools';
import { openPgHarness, resetHarness, PG_ENABLED, projectInput, type PgHarness } from '../../../packages/server/tests/pg/harness';

for (const backend of ['file', 'PostgreSQL'] as const) describe.skipIf(backend === 'PostgreSQL' && !PG_ENABLED)(`MCP complete catalogue and needs: ${backend}`, () => {
  let app: AppContract, pg: PgHarness | undefined;
  const users = new Map<string, User>();
  const save = vi.fn(async (_app: AppContract) => {});
  let channelId: string;
  const content = { kind: 'TESTING', summary: 'Test the contributor workflow', skills: ['Rust'], destination: { kind: 'PROJECT' } };
  beforeAll(async () => {
    if (backend === 'PostgreSQL') { pg = await openPgHarness(); await resetHarness(pg); app = pg.app; }
    else app = new MultiplayerApp();
    for (const id of ['owner', 'member', 'outsider']) users.set(id, await app.createSeedUser({ id, username: `mcp_${id}`, email: `${id}@quality.invalid`, displayName: id, password: 'Synthetic-only-12345' }));
    const p = await app.createSeedProject('owner', projectInput('mcp-quality'));
    await app.joinCommunity('member', p.id);
    await app.createSeedProject('owner', projectInput('mcp-hidden', { visibility: 'PRIVATE' }));
    channelId = (await app.loadProjectWorkspace(p.slug, 'owner')).channels[0]!.id;
  }, 60000);
  afterAll(async () => { await pg?.close(); });
  async function call(name: string, args: object, actorId = 'owner'): Promise<McpToolResult> {
    const handlers = createTandunaMcpHandlers({ getApp: async () => app, saveApp: save, resolveActor: async () => users.get(actorId) ?? null });
    const response = await handlers.POST(new Request('https://tanduna.test/api/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 'quality', method: 'tools/call', params: { name, arguments: args } }) }));
    expect(response.status).toBe(200);
    return (await response.json()).result;
  }
  it.each(TANDUNA_MCP_TOOLS.map(t => t.name))('rejects undeclared actor injection for %s without saving', async name => {
    const before = save.mock.calls.length;
    const result = await call(name, { actorId: 'outsider' });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toHaveProperty('error.code', 'INVALID_INPUT');
    expect(save.mock.calls.length).toBe(before);
  });
  it('publishes, reads, recovers and revisions a need without duplicate creation or silent overwrite', async () => {
    const create = { projectSlug: 'mcp-quality', requestKey: 'quality-original-key', content };
    const first = await call('tanduna.needs.publish', create);
    expect(first.isError).toBe(false);
    const need = first.structuredContent!.need as { id: string; revision: number };
    expect(need.revision).toBe(1);
    expect((await call('tanduna.needs.publish', create)).structuredContent).toMatchObject({ created: false, need: { id: need.id, revision: 1 } });
    const before = save.mock.calls.length;
    expect((await call('tanduna.needs.find_created', { projectSlug: 'mcp-quality', requestKey: create.requestKey })).structuredContent).toMatchObject({ need: { id: need.id } });
    expect((await call('tanduna.needs.get', { projectSlug: 'mcp-quality', needId: need.id })).structuredContent).toMatchObject({ need: { revision: 1 } });
    expect(save.mock.calls.length).toBe(before);
    const update = { projectSlug: 'mcp-quality', needId: need.id, expectedRevision: 1, content: { ...content, summary: 'Updated exact need' } };
    expect((await call('tanduna.needs.update', update)).structuredContent).toMatchObject({ need: { revision: 2 } });
    expect((await call('tanduna.needs.update', update)).structuredContent).toMatchObject({ need: { revision: 2 } });
    expect((await call('tanduna.needs.update', { ...update, content })).structuredContent).toMatchObject({ error: { code: 'CONFLICT' } });
    expect((await call('tanduna.needs.set_status', { projectSlug: 'mcp-quality', needId: need.id, expectedRevision: 2, status: 'FILLED' })).structuredContent).toMatchObject({ need: { revision: 3, status: 'FILLED' } });
    expect((await call('tanduna.needs.list_public', { kind: 'TESTING', skill: 'rust' })).structuredContent).toMatchObject({ items: [] });
    expect((await call('tanduna.needs.list', { projectSlug: 'mcp-quality', status: 'ALL' })).structuredContent).toMatchObject({ items: [{ id: need.id, status: 'FILLED' }] });
  });
  it('keeps private records out of public results and rejects member writes and caller-supplied authority', async () => {
    expect((await call('tanduna.needs.publish', { projectSlug: 'mcp-hidden', requestKey: 'private-original-key', content })).isError).toBe(false);
    expect((await call('tanduna.needs.list_public', {})).structuredContent).toMatchObject({ items: [] });
    expect((await call('tanduna.needs.list', { projectSlug: 'mcp-hidden' }, 'outsider')).structuredContent).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect((await call('tanduna.needs.publish', { projectSlug: 'mcp-quality', requestKey: 'member-original-key', content }, 'member')).structuredContent).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect((await call('tanduna.needs.publish', { projectSlug: 'mcp-quality', requestKey: 'invalid-target-key', content: { ...content, destination: { kind: 'TASK', id: 'missing' } } })).isError).toBe(true);
  });
  it('pages all tasks exactly once, bounds a bare call, filters and rejects invalid bounds', async () => {
    const project = await app.getPublicProject('mcp-quality', 'owner');
    const fields = { title: 'MCP task', goal: 'Complete a bounded task', body: 'Saved planning text', acceptanceCriteria: ['A verified result'], repositoryId: null, baseSha: null, allowedPaths: ['src/a.ts'], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none' as const, secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
    for (let i=0; i<31; i++) await app.createTask('owner', project.id, { ...fields, title: `MCP task ${i}` });
    const seen = new Set<string>(); let cursor: string | undefined;
    do {
      const r = await call('tanduna.tasks.list', { projectSlug: 'mcp-quality', limit: 7, view: 'all', ...(cursor ? { cursor } : {}) });
      expect(r.isError).toBe(false);
      const tasks = r.structuredContent!.tasks as Array<{ id: string }>;
      expect(tasks.length).toBeLessThanOrEqual(7);
      for (const task of tasks) { expect(seen.has(task.id)).toBe(false); seen.add(task.id); }
      cursor = (r.structuredContent!.page as { nextCursor: string | null }).nextCursor ?? undefined;
    } while(cursor);
    expect(seen.size).toBe(31);
    const bare = (await call('tanduna.tasks.list', { projectSlug: 'mcp-quality' })).structuredContent!;
    expect((bare.tasks as unknown[]).length).toBe(25);
    expect(bare.page).toMatchObject({ size: 25, total: 31, nextCursor: expect.any(String) });
    expect((bare.tasks as Record<string, unknown>[])[0]).toMatchObject({ hasPlanningRequirements: false });
    expect((bare.tasks as Record<string, unknown>[])[0]).not.toHaveProperty('planningRequirements');
    expect(((await call('tanduna.tasks.list', { projectSlug: 'mcp-quality', limit: 7, query: 'task 30' })).structuredContent!.tasks as unknown[]).length).toBe(1);
    expect((await call('tanduna.tasks.list', { projectSlug: 'mcp-quality', limit: 101 })).structuredContent).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
  it('posts and replays without loading channel history, then reports an uncertain save honestly', async () => {
    const history = vi.spyOn(app, 'getScopedChannel');
    const args = { projectSlug: 'mcp-quality', channelId, body: 'Original message', nonce: 'quality-message-nonce' };
    const first = await call('tanduna.channels.post_message', args);
    expect(first.isError).toBe(false); expect(history).not.toHaveBeenCalled();
    save.mockRejectedValueOnce(new Error('Synthetic post-write response failure'));
    const uncertain = await call('tanduna.channels.post_message', args);
    expect(uncertain.structuredContent).toMatchObject({ error: { code: 'OUTCOME_UNKNOWN' } });
    expect(uncertain.content[0]!.text).toContain('may already have been saved');
    const retry = await call('tanduna.channels.post_message', args);
    expect(retry.structuredContent).toMatchObject({ message: { id: (first.structuredContent!.message as { id: string }).id } });
    expect((await app.readChannelConversation('mcp-quality', channelId, 'owner')).messages).toHaveLength(1);
    history.mockRestore();
  });
});
