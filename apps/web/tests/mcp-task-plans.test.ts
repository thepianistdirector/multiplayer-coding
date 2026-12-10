import { type AppContract, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';

function transport(
  app: AppContract,
  saveApp: (app: AppContract) => Promise<void> = vi.fn(async () => {}),
) {
  const { POST } = createTandunaMcpHandlers({
    getApp: async () => app,
    saveApp,
    resolveActor: async () => ({ id: 'owner' }) as User,
  });
  return async (name: string, args: object) => {
    const response = await POST(
      new Request('https://tanduna.test/api/mcp', {
        method: 'POST',
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'ordinary-plan',
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      }),
    );
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.jsonrpc).toBe('2.0');
    expect(json.id).toBe('ordinary-plan');
    return json.result;
  };
}
describe('MCP quest lists and writes', () => {
  it('does not report a write as done before it is saved, and says so when saving fails', async () => {
    const app = { getScopedTask: vi.fn(async () => ({ task: { id: 'task1' } })), publishQuest: vi.fn(async () => ({ id: 'task1', status: 'READY' })) } as unknown as AppContract;
    const publish = { projectSlug: 'project', questId: 'task1', publish: true };
    let enterSave!: () => void;
    const entered = new Promise<void>((resolve) => { enterSave = resolve; });
    let finish!: () => void;
    const saving = new Promise<void>((resolve) => { finish = resolve; });
    let settled = false;
    const pending = transport(app, async () => { enterSave(); await saving; })('tanduna.quests.update', publish)
      .then((result) => { settled = true; return result; });
    await entered;
    expect(settled).toBe(false);
    finish();
    expect((await pending).isError).toBe(false);
    const failure = await transport(app, async () => { throw new Error('Fixture disk unavailable'); })('tanduna.quests.update', publish);
    expect(failure.isError).toBe(true);
    expect(failure.structuredContent).toMatchObject({ error: { code: 'OUTCOME_UNKNOWN' } });
    expect(failure.content[0].text).toContain('may already have been saved');
  });

  it('lists task summaries without their planning requirements, flagging which have them', async () => {
    const page = {
      project: { slug: 'mcp-plans' },
      tasks: [
        { id: 'with', title: 'Has requirements', planningRequirements: { schemaVersion: 1, models: { recommended: 'x' } } },
        { id: 'without', title: 'No requirements', planningRequirements: null },
      ],
      page: { size: 25, total: 2, nextCursor: null, previousCursor: null, reset: false },
    };
    const app = { listProjectTaskPage: vi.fn(async () => page) };
    const result = await transport(app as unknown as AppContract)('tanduna.quests.list', { projectSlug: 'mcp-plans' });
    const tasks = result.structuredContent.quests as Record<string, unknown>[];
    expect(tasks.find((task) => task.id === 'with')).toMatchObject({ hasPlanningRequirements: true });
    expect(tasks.find((task) => task.id === 'without')).toMatchObject({ hasPlanningRequirements: false });
    for (const task of tasks) expect(task).not.toHaveProperty('planningRequirements');
  });

});
