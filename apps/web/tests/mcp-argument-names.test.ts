import { describe, expect, it, vi } from 'vitest';
import type { AppContract, User } from '@multiplayer/server';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { docsFullMarkdown, MCP_ARGUMENT_NAMES } from '../lib/docs-reference';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { MCP_DEPRECATED_ARGUMENTS, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

// TD-106: one argument name per concept across every MCP tool; old names keep working for one release.
type Schema = { properties: Record<string, { deprecated?: boolean; description?: string }>; required: string[]; allOf?: { oneOf: { required: string[] }[] }[] };
const schemaOf = (name: string) => TANDUNA_MCP_TOOLS.find((tool) => tool.name === name)!.inputSchema as unknown as Schema;

function transport(app: AppContract) {
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: vi.fn(async () => {}), resolveActor: async () => ({ id: 'owner' }) as User });
  return async (name: string, args: object) => {
    const response = await POST(
      new Request('https://tanduna.test/api/mcp', {
        method: 'POST',
        headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'names', method: 'tools/call', params: { name, arguments: args } }),
      }),
    );
    return (await response.json()).result as { isError: boolean; content: { text: string }[] };
  };
}

describe('MCP argument names', () => {
  it('uses one name per concept: no tool asks for slug, snake_case IDs or the retired names', () => {
    const retired = new Set(['slug', 'task_id', 'project_slug', 'proposal_id', 'publication_id', 'expectedTaskRevision', 'expectedRequirement']);
    for (const tool of TANDUNA_MCP_TOOLS) {
      const { properties, required } = tool.inputSchema as unknown as Schema;
      const current = Object.keys(properties).filter((key) => !properties[key]!.deprecated);
      expect(current.filter((key) => retired.has(key)), tool.name).toEqual([]);
      expect(required.filter((key) => properties[key]?.deprecated), tool.name).toEqual([]);
    }
    // A plan draft's revision is expectedDraftRevision on both plan tools.
    for (const name of ['tanduna.task_plans.save_draft', 'tanduna.task_plans.submit_draft']) {
      expect(schemaOf(name).properties.expectedDraftRevision?.deprecated, name).toBeUndefined();
    }
    expect(schemaOf('tanduna.tasks.set_requirements').properties).toHaveProperty('expectedModelRequirement');
  });

  it('lets a schema-validating client send exactly one spelling: the canonical name or the old one', () => {
    // The required keys of these tools, minus the renamed one, which allOf/oneOf now requires.
    const satisfies = (schema: Schema, args: Record<string, unknown>) =>
      schema.required.every((key) => key in args) &&
      (schema.allOf ?? []).every(({ oneOf }) => oneOf.filter((option) => option.required.every((key) => key in args)).length === 1);
    for (const [tool, aliases] of Object.entries(MCP_DEPRECATED_ARGUMENTS)) {
      const schema = schemaOf(tool);
      const others = Object.fromEntries(schema.required.map((key) => [key, 'x']));
      for (const [old, canonical] of Object.entries(aliases)) {
        expect(schema.required, tool).not.toContain(old);
        expect(satisfies(schema, { ...others, [canonical]: 1 }), `${tool} ${canonical}`).toBe(true);
        expect(satisfies(schema, { ...others, [old]: 1 }), `${tool} ${old}`).toBe(true);
        expect(satisfies(schema, { ...others, [old]: 1, [canonical]: 1 }), `${tool} both`).toBe(false);
        expect(satisfies(schema, others), `${tool} neither`).toBe(false);
      }
    }
  });

  it('lists every old name as a deprecated alias of its canonical name', () => {
    for (const [tool, aliases] of Object.entries(MCP_DEPRECATED_ARGUMENTS)) {
      const { properties } = schemaOf(tool);
      for (const [old, canonical] of Object.entries(aliases)) {
        expect(properties[canonical], `${tool} ${canonical}`).toBeDefined();
        expect(properties[old], `${tool} ${old}`).toMatchObject({ deprecated: true, description: expect.stringContaining(`send ${canonical}`) });
      }
    }
  });

  it('accepts the old name, the new name, but never both at once', async () => {
    const app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@names.test', username: 'names_owner', displayName: 'Owner', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Argument names', slug: 'argument-names', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    const task = await app.createTask('owner', project.id, {
      title: 'Name the arguments', goal: 'One name per concept', body: 'Fixture', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null,
      allowedPaths: ['docs/**'], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
    });
    const call = transport(app);
    const scope = { projectSlug: project.slug, taskId: task.id };
    const requirement = { allowed: [{ provider: 'fixture', model: 'model-a', minEffort: 'high' }], note: null };

    expect(await call('tanduna.tasks.set_model_requirement', { ...scope, requirement, expectedModelRequirement: null })).toMatchObject({ isError: false });
    expect(await call('tanduna.tasks.set_model_requirement', { ...scope, requirement: null, expectedRequirement: requirement })).toMatchObject({ isError: false });
    expect((await app.getScopedTask(project.slug, task.id, 'owner')).task.modelRequirement).toBeNull();

    for (const [tool, aliases] of Object.entries(MCP_DEPRECATED_ARGUMENTS)) {
      for (const [old, canonical] of Object.entries(aliases)) {
        const both = await call(tool, { ...scope, [old]: null, [canonical]: null });
        expect(both.isError, tool).toBe(true);
        expect(both.content[0]!.text, tool).toContain(`Send ${canonical} only; ${old} is its deprecated name`);
      }
    }
  });

  it('documents the canonical names and the deprecated ones', () => {
    const docs = docsFullMarkdown();
    expect(docs).toContain('### Argument names');
    for (const entry of MCP_ARGUMENT_NAMES) expect(docs).toContain(`- \`${entry.name}\`: ${entry.meaning}`);
    for (const [tool, aliases] of Object.entries(MCP_DEPRECATED_ARGUMENTS)) {
      for (const [old, canonical] of Object.entries(aliases)) expect(docs).toContain(`- ${tool}: \`${old}\` → \`${canonical}\``);
    }
  });
});
