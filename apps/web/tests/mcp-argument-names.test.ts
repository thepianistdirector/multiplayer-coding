import { describe, expect, it, vi } from 'vitest';
import { PROJECT_SLUG_MAX } from '@multiplayer/domain';
import type { AppContract, User } from '@multiplayer/server';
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
    const retired = new Set(['slug', 'taskId', 'task_id', 'project_slug', 'proposal_id', 'publication_id', 'expectedTaskRevision', 'expectedRequirement']);
    for (const tool of TANDUNA_MCP_TOOLS) {
      const { properties, required } = tool.inputSchema as unknown as Schema;
      const current = Object.keys(properties).filter((key) => !properties[key]!.deprecated);
      expect(current.filter((key) => retired.has(key)), tool.name).toEqual([]);
      expect(required.filter((key) => properties[key]?.deprecated), tool.name).toEqual([]);
    }
    expect(schemaOf('tanduna.projects.create').required).toContain('repositoryCandidateId');
    // The documented names are arguments some tool takes.
    const taken = new Set(TANDUNA_MCP_TOOLS.flatMap((tool) => Object.keys((tool.inputSchema as unknown as Schema).properties)));
    expect(MCP_ARGUMENT_NAMES.map((entry) => entry.name).filter((name) => !taken.has(name))).toEqual([]);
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

  it('refuses the old name and the new one together', async () => {
    const call = transport({} as AppContract);
    for (const [tool, aliases] of Object.entries(MCP_DEPRECATED_ARGUMENTS)) {
      for (const [old, canonical] of Object.entries(aliases)) {
        const both = await call(tool, { [old]: null, [canonical]: null });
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

it('tells an agent the longest project address the server accepts', () => {
  const create = TANDUNA_MCP_TOOLS.find((tool) => tool.name === 'tanduna.projects.create')!;
  const properties = (create.inputSchema as { properties: Record<string, { maxLength?: number }> }).properties;
  expect(properties.projectSlug?.maxLength).toBe(PROJECT_SLUG_MAX);
});
