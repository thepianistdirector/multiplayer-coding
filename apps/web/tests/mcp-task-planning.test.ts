import { describe, expect, it, vi } from 'vitest';
import { type AppContract, type User, type TaskPlanningRequirements } from '@multiplayer/server';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

const preferred = { provider: 'fixture-a', model: 'preferred', effort: 'high' as const };
const fallback = { provider: 'fixture-b', model: 'fallback', effort: 'medium' as const };
const requirements: TaskPlanningRequirements = {
  schemaVersion: 1,
  repository: null,
  models: { recommended: preferred, fallback, allowed: [preferred, fallback] },
  deliverable: {
    kind: 'reviewed_document',
    description: '  Preserve this\r\n````\n# saved text 🧭  ',
  },
  verification: {
    automated: { commands: ['pnpm test'], notApplicableReason: null },
    manual: {
      steps: ['Walk the first session.'],
      evidence: ['Attach observed role notes.'],
      notApplicableReason: null,
    },
  },
  acceptanceWorkflow: ['Contributor maps evidence.', 'Maintainer repeats material checks.'],
  requiredSkills: [],
};
const modelRequirement = {
  allowed: [preferred, fallback].map(({ provider, model, effort }) => ({
    provider,
    model,
    minEffort: effort,
  })),
  note: 'Planning instructions only.',
};
const fields = {
  title: 'Review first session',
  goal: 'Make the session understandable',
  body: 'Walk through the paper protocol.',
  acceptanceCriteria: ['Each role has a useful first action'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['docs/**'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'reviewed_document',
};
function transport(
  app: AppContract,
  actor = 'owner',
  saveApp = vi.fn(async (_app: AppContract) => {}),
) {
  const { POST } = createTandunaMcpHandlers({
    getApp: async () => app,
    saveApp,
    resolveActor: async () => ({ id: actor }) as User,
  });
  return {
    saveApp,
    call: async (name: string, args: object) => {
      const response = await POST(
        new Request('https://tanduna.test/api/mcp', {
          method: 'POST',
          headers: {
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'planning',
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        }),
      );
      expect(response.status).toBe(200);
      return (await response.json()).result;
    },
  };
}
async function fixture() {
  const app = await createTestApp();
  for (const id of ['owner', 'member'])
    await app.createSeedUser({
      id,
      email: `${id}@planning.test`,
      username: `planning_${id}`,
      displayName: id,
      password: 'password123',
    });
  const project = await app.createSeedProject('owner', {
    name: 'Planning transport',
    slug: 'planning-transport',
    tagline: 'Local only',
    descriptionMarkdown: 'Fixture',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  await app.joinCommunity('member', project.id);
  const task = await app.createTask('owner', project.id, structuredClone(fields));
  return { app, task, scope: { projectSlug: project.slug, taskId: task.id } };
}

describe('MCP task planning through the ordinary AppContract', () => {
  it('advertises exact bounded shapes, required concurrency values and the retained repository-first tools', () => {
    const get = TANDUNA_MCP_TOOLS.find((t) => t.name === 'tanduna.tasks.get_requirements')!;
    const set = TANDUNA_MCP_TOOLS.find((t) => t.name === 'tanduna.tasks.set_requirements')!;
    const model = TANDUNA_MCP_TOOLS.find((t) => t.name === 'tanduna.tasks.set_model_requirement')!;
    expect(get.annotations.readOnlyHint).toBe(true);
    expect(set.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    });
    expect(set.inputSchema.required).toEqual([
      'projectSlug',
      'taskId',
      'expectedRevision',
      'requirements',
    ]);
    expect(model.inputSchema.allOf).toEqual([
      { oneOf: [{ required: ['expectedModelRequirement'] }, { required: ['expectedRequirement'] }] },
    ]);
    expect(JSON.stringify(set.inputSchema)).not.toContain('observedAt');
    expect(JSON.stringify(set.inputSchema)).toContain('additionalProperties');
    expect(TANDUNA_MCP_TOOLS.some((t) => t.name === 'tanduna.repositories.candidates')).toBe(true);
    expect(
      TANDUNA_MCP_TOOLS.find((t) => t.name === 'tanduna.projects.create')!.inputSchema.required,
    ).toContain('repositoryCandidateId');
  });
  it('saves, reads and clears exact incomplete drafts with authoritative revision and completeness', async () => {
    const { app, task, scope } = await fixture();
    const { call, saveApp } = transport(app);
    const revision = task.revision;
    const result = await call('tanduna.tasks.set_requirements', {
      ...scope,
      requirements,
      expectedRevision: revision,
    });
    expect(result).toMatchObject({
      isError: false,
      structuredContent: {
        task: {
          revision: revision + 1,
          planningRequirements: requirements,
          planningSourceEvidence: null,
        },
        completeness: { status: 'INCOMPLETE' },
      },
    });
    expect(result.structuredContent.completeness.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'repository' })]),
    );
    expect(await call('tanduna.tasks.get_requirements', scope)).toEqual(result);
    expect(saveApp).toHaveBeenCalledTimes(1);
    expect(
      (await call('tanduna.tasks.brief', scope)).structuredContent.planning.requirements,
    ).toEqual(requirements);
    const clear = await call('tanduna.tasks.set_requirements', {
      ...scope,
      requirements: null,
      expectedRevision: revision + 1,
    });
    expect(clear).toMatchObject({
      isError: false,
      structuredContent: { task: { revision: revision + 2, planningRequirements: null } },
    });
    expect(
      (await app.getTaskPlanningRequirements('owner', task.id)).task.planningRequirements,
    ).toBeNull();
  });
  it('rejects stale requirements and concurrent losing edits without overwriting the winner', async () => {
    const { app, task, scope } = await fixture();
    const revision = task.revision;
    const { call, saveApp } = transport(app);
    const other = { ...requirements, acceptanceWorkflow: ['A different ordered workflow.'] };
    const results = await Promise.all([
      call('tanduna.tasks.set_requirements', {
        ...scope,
        requirements,
        expectedRevision: revision,
      }),
      call('tanduna.tasks.set_requirements', {
        ...scope,
        requirements: other,
        expectedRevision: revision,
      }),
    ]);
    expect(results.filter((r) => !r.isError)).toHaveLength(1);
    expect(results.find((r) => r.isError).content[0].text).toContain('CONFLICT');
    expect(saveApp).toHaveBeenCalledTimes(1);
    expect(
      (await app.getTaskPlanningRequirements('owner', task.id)).task.planningRequirements,
    ).toEqual(results.find((r) => !r.isError).structuredContent.task.planningRequirements);
  });
  it('refuses a save planned from models that are no longer the saved ones', async () => {
    const { app, task, scope } = await fixture();
    const { call, saveApp } = transport(app);
    await app.setTaskModelRequirement('owner', task.id, modelRequirement, null);
    const stale = await call('tanduna.tasks.set_requirements', {
      ...scope,
      requirements,
      expectedRevision: task.revision,
      expectedModelRequirement: null,
    });
    expect(stale.isError).toBe(true);
    expect(stale.content[0].text).toContain('CONFLICT');
    expect(saveApp).not.toHaveBeenCalled();
    const saved = await call('tanduna.tasks.set_requirements', {
      ...scope,
      requirements,
      expectedRevision: task.revision,
      expectedModelRequirement: modelRequirement,
    });
    expect(saved.isError).toBeFalsy();
    expect(saved.structuredContent.task.planningRequirements).toEqual(requirements);
  });
  it('rejects missing revisions, hidden observations and malformed nested requirements before a setter', async () => {
    const setTaskPlanningRequirements = vi.fn();
    const { call, saveApp } = transport({ setTaskPlanningRequirements } as unknown as AppContract);
    const base = { projectSlug: 'fixture', taskId: 'task', requirements, expectedRevision: 1 };
    for (const input of [
      { ...base, expectedRevision: undefined },
      { ...base, expectedRevision: null },
      { ...base, planningSourceEvidence: { repository: null, skills: [] } },
      { ...base, requirements: { ...requirements, sourceEvidence: {} } },
      {
        ...base,
        requirements: {
          ...requirements,
          models: { ...requirements.models, executedModel: preferred },
        },
      },
      { ...base, requirements: { ...requirements, acceptanceWorkflow: ['x'.repeat(2001)] } },
    ])
      expect(await call('tanduna.tasks.set_requirements', input)).toMatchObject({ isError: true });
    expect(setTaskPlanningRequirements).not.toHaveBeenCalled();
    expect(saveApp).not.toHaveBeenCalled();
  });
  it('keeps maintainer drafts nonenumerating for members and mismatched project slugs', async () => {
    const { app, task, scope } = await fixture();
    const member = transport(app, 'member');
    const calls = [
      ['tanduna.tasks.get_requirements', scope],
      [
        'tanduna.tasks.set_requirements',
        { ...scope, requirements, expectedRevision: task.revision },
      ],
      [
        'tanduna.tasks.set_model_requirement',
        { ...scope, requirement: modelRequirement, expectedRequirement: null },
      ],
    ] as const;
    for (const [name, input] of calls) {
      const result = await member.call(name, input);
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(
        'NOT_FOUND: The requested project or item is unavailable to this Tanduna user.',
      );
    }
    expect(member.saveApp).not.toHaveBeenCalled();
    expect(
      (
        await transport(app).call('tanduna.tasks.get_requirements', {
          ...scope,
          projectSlug: 'another-project',
        })
      ).isError,
    ).toBe(true);
  });
  it('uses the observed model value including null, rejects stale values and preserves server normalization', async () => {
    const { app, task, scope } = await fixture();
    const { call, saveApp } = transport(app);
    const result = await call('tanduna.tasks.set_model_requirement', {
      ...scope,
      requirement: { ...modelRequirement, note: '  Planning instructions only.  ' },
      expectedRequirement: null,
    });
    expect(result).toMatchObject({
      isError: false,
      structuredContent: { task: { modelRequirement } },
    });
    const conflict = await call('tanduna.tasks.set_model_requirement', {
      ...scope,
      requirement: null,
      expectedRequirement: null,
    });
    expect(conflict.content[0].text).toContain('CONFLICT');
    expect(saveApp).toHaveBeenCalledTimes(1);
    const cleared = await call('tanduna.tasks.set_model_requirement', {
      ...scope,
      requirement: null,
      expectedRequirement: modelRequirement,
    });
    expect(cleared).toMatchObject({
      isError: false,
      structuredContent: { task: { modelRequirement: null } },
    });
    expect(
      (await app.getTaskPlanningRequirements('owner', task.id)).task.modelRequirement,
    ).toBeNull();
  });
  it('rejects omitted observed model values and undeclared model fields before a setter', async () => {
    const setTaskModelRequirement = vi.fn();
    const { call, saveApp } = transport({ setTaskModelRequirement } as unknown as AppContract);
    const base = {
      projectSlug: 'fixture',
      taskId: 'task',
      requirement: modelRequirement,
      expectedRequirement: null,
    };
    for (const input of [
      { ...base, expectedRequirement: undefined },
      { ...base, expectedRequirement: { ...modelRequirement, attested: true } },
      {
        ...base,
        requirement: {
          ...modelRequirement,
          allowed: [{ ...modelRequirement.allowed[0], executed: true }],
        },
      },
    ])
      expect(await call('tanduna.tasks.set_model_requirement', input)).toMatchObject({
        isError: true,
      });
    expect(setTaskModelRequirement).not.toHaveBeenCalled();
    expect(saveApp).not.toHaveBeenCalled();
  });
  it('protects full-field updates with an optional observed revision while preserving the older call shape', async () => {
    const { app, task, scope } = await fixture();
    const revision = task.revision;
    const { call } = transport(app);
    expect(
      await call('tanduna.tasks.update', {
        ...scope,
        fields: { ...fields, title: 'First update' },
        expectedRevision: revision,
      }),
    ).toMatchObject({ isError: false, structuredContent: { task: { revision: revision + 1 } } });
    const stale = await call('tanduna.tasks.update', {
      ...scope,
      fields: { ...fields, title: 'Stale update' },
      expectedRevision: revision,
    });
    expect(stale.content[0].text).toContain('CONFLICT');
    expect((await app.getScopedTask(scope.projectSlug, task.id, 'owner')).task.title).toBe(
      'First update',
    );
    const updateTask = vi.fn(async () => task);
    const old = transport({
      getScopedTask: async () => ({ task }),
      updateTask,
    } as unknown as AppContract);
    expect(await old.call('tanduna.tasks.update', { ...scope, fields })).toMatchObject({
      isError: false,
    });
    expect(updateTask).toHaveBeenCalledExactlyOnceWith('owner', task.id, fields);
  });
  it('preserves frozen publication fields when MCP planning, model or revision edits are attempted', async () => {
    const { app, task, scope } = await fixture();
    const poll = await app.createProposal(
      'owner',
      task.projectId,
      'Frozen planning fixture',
      'Synthetic planning only',
    );
    const publication = await app.submitTaskPublication('owner', task.projectId, {
      proposalId: poll.id,
      optionKey: 'yes',
      taskIds: [task.id],
    });
    const before = JSON.stringify(
      (await app.getTaskPublication(scope.projectSlug, publication.id, 'owner')).request,
    );
    const { call, saveApp } = transport(app);
    for (const [name, args] of [
      [
        'tanduna.tasks.set_requirements',
        { ...scope, requirements, expectedRevision: task.revision },
      ],
      [
        'tanduna.tasks.set_model_requirement',
        { ...scope, requirement: modelRequirement, expectedRequirement: null },
      ],
      [
        'tanduna.tasks.update',
        {
          ...scope,
          fields: { ...fields, title: 'Changed frozen task' },
          expectedRevision: task.revision,
        },
      ],
    ] as const)
      expect(await call(name, args)).toMatchObject({ isError: true });
    expect(saveApp).not.toHaveBeenCalled();
    expect(
      JSON.stringify(
        (await app.getTaskPublication(scope.projectSlug, publication.id, 'owner')).request,
      ),
    ).toBe(before);
    const current = await app.getTaskPlanningRequirements('owner', task.id);
    expect(current.task.revision).toBe(task.revision);
    expect(current.task.planningRequirements).toBeNull();
    expect(current.task.modelRequirement).toBeNull();
  });
  it('never reports successful planning transport persistence after the host save fails', async () => {
    const { app, task, scope } = await fixture();
    const { call } = transport(
      app,
      'owner',
      vi.fn(async () => {
        throw new Error('local write failed');
      }),
    );
    expect(
      await call('tanduna.tasks.set_requirements', {
        ...scope,
        requirements,
        expectedRevision: task.revision,
      }),
    ).toMatchObject({ isError: true });
  });
});
