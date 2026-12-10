import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  MultiplayerApp,
  loadDatabase,
  persistDatabase,
  type AppContract,
  type TaskPublication,
  type User,
} from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { compactPublication, OUTLINE_TASKS, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { AGENT_SETUP_BRIEF } from '../lib/agent-setup-brief';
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
const names = [
  'tanduna.task_plans.get_draft',
  'tanduna.task_plans.save_draft',
  'tanduna.task_plans.submit_draft',
  'tanduna.task_plans.list_published',
];
const plan = {
  optionKey: 'yes',
  waves: [{ name: 'Foundation', taskIds: ['task1'] }],
  unassignedTaskIds: ['task2'],
  dependencies: [{ taskId: 'task2', dependsOnTaskIds: ['task1'] }],
};
const input = { projectSlug: 'mcp-plans', proposalId: 'poll1', expectedRevision: null, plan };

describe('ordinary MCP poll-bound task plans', () => {
  it('advertises the four explicit lifecycle tools and revision requirements without execution or publication claims', () => {
    expect(TANDUNA_MCP_TOOLS).toHaveLength(51);
    expect(TANDUNA_MCP_TOOLS.filter(tool => names.includes(tool.name)).map((tool) => tool.name)).toEqual(names);
    const [get, save, submit, list] = TANDUNA_MCP_TOOLS.filter(tool => names.includes(tool.name));
    expect(get!.annotations.readOnlyHint).toBe(true);
    expect(list!.annotations.readOnlyHint).toBe(true);
    expect(save!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false, destructiveHint: true });
    expect(submit!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true });
    expect(save!.inputSchema.required).toEqual(['projectSlug', 'proposalId', 'plan']);
    expect(save!.inputSchema.allOf).toEqual([
      { oneOf: [{ required: ['expectedDraftRevision'] }, { required: ['expectedRevision'] }] },
    ]);
    expect(submit!.inputSchema.required).toEqual([
      'projectSlug',
      'proposalId',
      'expectedDraftRevision',
    ]);
    expect(submit!.description).toContain('does not execute tasks, cast votes or publish');
    expect(submit!.description).toContain('actual passing review');
    for (const name of names) expect(docsFullMarkdown()).toContain(name);
    expect(AGENT_SETUP_BRIEF).toContain('expectedDraftRevision');
    expect(AGENT_SETUP_BRIEF).toContain('it does not execute tasks, vote or publish');
  });

  it('reads, saves, reloads, rejects stale revisions and submits only the saved plan through the actual handler', async () => {
    const app = new MultiplayerApp();
    await app.createSeedUser({
      id: 'owner',
      email: 'mcp-plan@local.test',
      username: 'mcpplan',
      displayName: 'Owner',
      password: 'password123',
    });
    const project = await app.createSeedProject('owner', {
      name: 'MCP plans',
      slug: 'mcp-plans',
      tagline: 'Fixture',
      descriptionMarkdown: 'Fixture only',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const taskIds: string[] = [];
    for (const title of ['First task', 'Second task'])
      taskIds.push(
        (
          await app.createTask('owner', project.id, {
            title,
            goal: 'Explain the work',
            body: 'Saved instructions',
            acceptanceCriteria: ['Clear'],
            repositoryId: null,
            baseSha: null,
            allowedPaths: [],
            prohibitedPaths: [],
            requiredCommands: [],
            networkPolicy: 'none',
            secretScope: [],
            maxExecutionPermissions: [],
            expectedArtifactType: null,
          })
        ).id,
      );
    const poll = await app.createProposal('owner', project.id, 'Choose plan', 'Saved poll content');
    const dir = await mkdtemp(path.join(tmpdir(), 'mcp-task-plans-'));
    try {
      const file = path.join(dir, 'app.json');
      const save = vi.fn(async () => persistDatabase(app.db, file));
      const call = transport(app, save);
      const scoped = { projectSlug: project.slug, proposalId: poll.id };
      expect(await call(names[0]!, scoped)).toMatchObject({
        isError: false,
        structuredContent: { draft: null },
      });
      expect(save).not.toHaveBeenCalled();
      const initialPlan = {
        optionKey: 'yes',
        waves: [{ name: 'Foundation', taskIds: [taskIds[0]!] }],
        unassignedTaskIds: [taskIds[1]!],
        dependencies: [{ taskId: taskIds[1]!, dependsOnTaskIds: [taskIds[0]!] }],
      };
      const saved = await call(names[1]!, { ...scoped, expectedRevision: null, plan: initialPlan });
      expect(saved).toMatchObject({
        isError: false,
        structuredContent: { draft: { revision: 1 } },
      });
      const draft = saved.structuredContent.draft;
      expect(draft.plan.waves[0].id).toMatch(/^wave_/);
      const reloaded = new MultiplayerApp(await loadDatabase(file));
      expect((await transport(reloaded)(names[0]!, scoped)).structuredContent.draft).toEqual(draft);
      const nextPlan = structuredClone(draft.plan);
      nextPlan.waves[0].name = 'Confirmed foundation';
      const second = await call(names[1]!, { ...scoped, expectedRevision: 1, plan: nextPlan });
      expect(second.structuredContent.draft.plan.waves[0].id).toBe(draft.plan.waves[0].id);
      const before = JSON.stringify(app.db.taskPublicationDrafts);
      const stale = await call(names[1]!, { ...scoped, expectedRevision: 1, plan: draft.plan });
      expect(stale.isError).toBe(true);
      expect(stale.content[0].text).toContain('CONFLICT');
      expect(JSON.stringify(app.db.taskPublicationDrafts)).toBe(before);
      expect(save).toHaveBeenCalledTimes(2);
      const staleSubmit = await call(names[2]!, { ...scoped, expectedDraftRevision: 1 });
      expect(staleSubmit.isError).toBe(true);
      expect(app.db.taskPublications).toHaveLength(0);
      const submitted = await call(names[2]!, { ...scoped, expectedDraftRevision: 2 });
      expect(submitted).toMatchObject({
        isError: false,
        structuredContent: {
          publication: {
            status: 'SUBMITTED',
            review: { status: 'PENDING' },
            request: { plan: { schemaVersion: 3, tasks: [expect.objectContaining({ title: 'First task', dependsOnTaskIds: [] }), expect.objectContaining({ title: 'Second task', waveId: null })] } },
          },
        },
      });
      expect(submitted.structuredContent.publication.request.plan.waves[0].name).toBe(
        'Confirmed foundation',
      );
      // The outline replaces the frozen snapshot: no task body or instructions in the response.
      expect(submitted.structuredContent.publication.request.snapshot).toBeUndefined();
      expect(JSON.stringify(submitted.structuredContent)).not.toContain('Saved instructions');
      expect(save).toHaveBeenCalledTimes(3);
      const disk = new MultiplayerApp(await loadDatabase(file));
      const { snapshot: frozen, ...binding } = disk.db.taskPublications[0]!.request;
      expect(submitted.structuredContent.publication.request).toMatchObject(binding);
      expect(frozen.tasks[0]!.fields.body).toBe('Saved instructions');
      expect(
        (await call(names[3]!, { projectSlug: project.slug, limit: 1 })).structuredContent,
      ).toEqual({ plans: [], nextCursor: null, reset: false });
      expect(save).toHaveBeenCalledTimes(3);
      expect(app.db.proposalVotes).toHaveLength(0);
      expect(app.db.runs).toHaveLength(0);
      const retry = await call(names[2]!, { ...scoped, expectedDraftRevision: 2 });
      expect(retry.structuredContent.publication.id).toBe(
        submitted.structuredContent.publication.id,
      );
      expect(app.db.taskPublications).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each([
    [names[1], { ...input, expectedRevision: undefined }],
    [names[1], { ...input, expectedRevision: 1.5 }],
    [names[1], { ...input, plan: { ...plan, extra: 'unrecognized' } }],
    [
      names[1],
      { ...input, plan: { ...plan, waves: [{ name: 'Wave', taskIds: ['task1'], extra: true }] } },
    ],
    [
      names[1],
      { ...input, plan: { ...plan, waves: [{ name: 'x'.repeat(81), taskIds: ['task1'] }] } },
    ],
    [
      names[1],
      {
        ...input,
        plan: { ...plan, waves: Array.from({ length: 33 }, () => ({ name: 'Wave', taskIds: [] })) },
      },
    ],
    [names[1], { ...input, plan: { ...plan, unassignedTaskIds: ['task1'] } }],
    [
      names[1],
      {
        ...input,
        plan: { ...plan, dependencies: [{ taskId: 'task1', dependsOnTaskIds: ['missing'] }] },
      },
    ],
    [
      names[1],
      {
        ...input,
        plan: {
          ...plan,
          unassignedTaskIds: Array.from({ length: 1001 }, (_, index) => `task${index}`),
        },
      },
    ],
    [names[2], { projectSlug: 'mcp-plans', proposalId: 'poll1', expectedDraftRevision: null }],
    [names[2], { projectSlug: 'mcp-plans', proposalId: 'poll1', expectedDraftRevision: 1, plan }],
    [names[3], { projectSlug: 'mcp-plans', limit: 26 }],
    [names[3], { projectSlug: 'mcp-plans', cursor: 'x'.repeat(4097) }],
  ])(
    'returns a JSON tool error for malformed nested/revision input case %#',
    async (name, args) => {
      const app = {
        getProjectBySlug: vi.fn(),
        saveTaskPublicationDraft: vi.fn(),
        submitTaskPublicationDraft: vi.fn(),
        listPublishedTaskPlans: vi.fn(),
      };
      const save = vi.fn(async () => {});
      const result = await transport(app as unknown as AppContract, save)(name!, args as object);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({ error: { code: 'INVALID_INPUT' } });
      expect(result.content[0].text.length).toBeGreaterThan(0);
      expect(app.getProjectBySlug).not.toHaveBeenCalled();
      expect(app.saveTaskPublicationDraft).not.toHaveBeenCalled();
      expect(app.submitTaskPublicationDraft).not.toHaveBeenCalled();
      expect(app.listPublishedTaskPlans).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    },
  );

  it.each([names[1], names[2]])(
    'does not return mutation success before persistence, and reports persistence failure for %s',
    async (name) => {
      const app = {
        getProjectBySlug: vi.fn(async () => ({ id: 'project1' })),
        saveTaskPublicationDraft: vi.fn(async () => ({ revision: 1 })),
        submitTaskPublicationDraft: vi.fn(async () => ({
          id: 'publication1',
          review: { status: 'PENDING' },
          request: {
            requestId: 'request1',
            snapshotHash: 'hash1',
            snapshot: { schemaVersion: 3, approval: { proposalId: 'poll1', optionKey: 'yes', title: 'Plan', body: '' }, waves: [], tasks: [] },
          },
        })),
      };
      const args =
        name === names[1]
          ? input
          : { projectSlug: 'mcp-plans', proposalId: 'poll1', expectedDraftRevision: 1 };
      let enterSave!: () => void;
      const entered = new Promise<void>((resolve) => {
        enterSave = resolve;
      });
      let finish!: () => void;
      const saving = new Promise<void>((resolve) => {
        finish = resolve;
      });
      let settled = false;
      const pending = transport(app as unknown as AppContract, async () => {
        enterSave();
        await saving;
      })(name!, args).then((result) => {
        settled = true;
        return result;
      });
      await entered;
      expect(settled).toBe(false);
      finish();
      expect((await pending).isError).toBe(false);
      const failure = await transport(app as unknown as AppContract, async () => {
        throw new Error('Fixture disk unavailable');
      })(name!, args);
      expect(failure.isError).toBe(true);
      expect(failure.structuredContent).toMatchObject({ error: { code: 'OUTCOME_UNKNOWN' } });
      expect(failure.content[0].text).toContain('may already have been saved');
    },
  );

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
      await transport(app as unknown as AppContract, save)(names[3]!, {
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
