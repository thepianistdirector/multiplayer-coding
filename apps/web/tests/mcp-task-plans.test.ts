import { type AppContract, type TaskPublication, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { compactPublication, OUTLINE_TASKS, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { docsFullMarkdown } from '../lib/docs-reference';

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
describe('MCP quest lists and published plans', () => {
  it('advertises published plans as a read and documents them', () => {
    const tool = TANDUNA_MCP_TOOLS.find((candidate) => candidate.name === 'tanduna.task_plans.list_published')!;
    expect(tool.annotations.readOnlyHint).toBe(true);
    expect(docsFullMarkdown()).toContain(tool.name);
  });

  it('does not report a write as done before it is saved, and says so when saving fails', async () => {
    const app = { publishQuest: vi.fn(async () => ({ id: 'task1', status: 'READY' })) } as unknown as AppContract;
    let enterSave!: () => void;
    const entered = new Promise<void>((resolve) => { enterSave = resolve; });
    let finish!: () => void;
    const saving = new Promise<void>((resolve) => { finish = resolve; });
    let settled = false;
    const pending = transport(app, async () => { enterSave(); await saving; })('tanduna.tasks.publish', { taskId: 'task1' })
      .then((result) => { settled = true; return result; });
    await entered;
    expect(settled).toBe(false);
    finish();
    expect((await pending).isError).toBe(false);
    const failure = await transport(app, async () => { throw new Error('Fixture disk unavailable'); })('tanduna.tasks.publish', { taskId: 'task1' });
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
    const result = await transport(app as unknown as AppContract)('tanduna.tasks.list', { projectSlug: 'mcp-plans' });
    const tasks = result.structuredContent.tasks as Record<string, unknown>[];
    expect(tasks.find((task) => task.id === 'with')).toMatchObject({ hasPlanningRequirements: true });
    expect(tasks.find((task) => task.id === 'without')).toMatchObject({ hasPlanningRequirements: false });
    for (const task of tasks) expect(task).not.toHaveProperty('planningRequirements');
  });

  it('bounds the outline of the largest valid plan and keeps its counts', () => {
    const id = (n: number) => `tsk_${String(n).padStart(32, '0')}`;
    const first = Array.from({ length: 100 }, (_, i) => id(i));
    const tasks = Array.from({ length: 1000 }, (_, i) => ({
      taskId: id(i), revision: 1, revisionId: `r${i}`, waveId: i < 100 ? 'w1' : 'w2', modelRequirement: null,
      dependsOnTaskIds: i < 100 ? [] : first, fields: { title: 'T'.repeat(200), body: 'Full instructions' },
    }));
    const publication = { id: 'p', request: { requestId: 'r', snapshotHash: 'h', snapshot: { schemaVersion: 2, approval: { proposalId: 'poll', optionKey: 'yes', title: 'Plan', body: '' }, waves: [{ id: 'w1', name: 'One' }, { id: 'w2', name: 'Two' }], tasks } } } as unknown as TaskPublication;
    const one = compactPublication(publication);
    expect(JSON.stringify(one).length).toBeLessThan(30_000);
    expect(one.request.plan).toMatchObject({ taskCount: 1000, moreTasks: 950 });
    expect(compactPublication(publication, OUTLINE_TASKS.list).request.plan.tasks).toHaveLength(10);
    const late = compactPublication({ ...publication, request: { ...publication.request, snapshot: { ...publication.request.snapshot, tasks: tasks.slice(100) } } } as unknown as TaskPublication).request.plan.tasks[0]!;
    expect(late).toMatchObject({ dependencyCount: 100, dependsOnTaskIds: first.slice(0, 5) });
  });

  it('forwards scoped bounded plan pagination with plan outlines and never saves a read', async () => {
    const snapshot = {
      schemaVersion: 2,
      approval: { proposalId: 'poll', optionKey: 'yes', title: 'Plan', body: 'Long poll body' },
      waves: [{ id: 'w1', name: 'Foundation' }],
      tasks: [{ taskId: 't1', revision: 1, revisionId: 'r1', waveId: 'w1', dependsOnTaskIds: [], modelRequirement: null, fields: { title: 'First quest', body: 'Full instructions' } }],
    };
    const result = {
      plans: [{ id: 'published-fixture', request: { requestId: 'req', snapshotHash: 'hash', snapshot } }],
      nextCursor: 'next-page',
      reset: false,
    };
    const outline = {
      plans: [{ id: 'published-fixture', request: { requestId: 'req', snapshotHash: 'hash', plan: { schemaVersion: 2, proposalId: 'poll', optionKey: 'yes', title: 'Plan', waves: [{ id: 'w1', name: 'Foundation' }], taskCount: 1, tasks: [{ taskId: 't1', revision: 1, title: 'First quest', waveId: 'w1', dependsOnTaskIds: [], dependencyCount: 0 }], moreTasks: 0 } } }],
      nextCursor: 'next-page',
      reset: false,
    };
    const app = { listPublishedTaskPlans: vi.fn(async () => result) };
    const save = vi.fn(async () => {});
    expect(
      await transport(app as unknown as AppContract, save)('tanduna.task_plans.list_published', {
        projectSlug: 'mcp-plans',
        limit: 2,
        cursor: 'saved-cursor',
      }),
    ).toMatchObject({ isError: false, structuredContent: outline });
    expect(app.listPublishedTaskPlans).toHaveBeenCalledExactlyOnceWith('mcp-plans', 'owner', {
      limit: 2,
      cursor: 'saved-cursor',
    });
    expect(save).not.toHaveBeenCalled();
  });
});
