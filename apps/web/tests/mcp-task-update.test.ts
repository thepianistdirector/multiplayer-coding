import { describe, expect, it, vi } from 'vitest';
import { type AppContract, type User } from '@multiplayer/server';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';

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

describe('MCP quest edits', () => {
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
  it('preserves frozen publication fields when an edit is attempted', async () => {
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
    expect(
      await call('tanduna.tasks.update', {
        ...scope,
        fields: { ...fields, title: 'Changed frozen task' },
        expectedRevision: task.revision,
      }),
    ).toMatchObject({ isError: true });
    expect(saveApp).not.toHaveBeenCalled();
    expect(
      JSON.stringify(
        (await app.getTaskPublication(scope.projectSlug, publication.id, 'owner')).request,
      ),
    ).toBe(before);
    expect((await app.getScopedTask(scope.projectSlug, task.id, 'owner')).task.revision).toBe(
      task.revision,
    );
  });
});
