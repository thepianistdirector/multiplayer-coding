import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { callTandunaMcpTool, domainErrorHint, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

const call = (error: DomainError) => {
  const getTaskPublicationDraft = vi.fn().mockRejectedValue(error);
  return callTandunaMcpTool('tanduna.task_plans.get_draft', { projectSlug: 'project', proposalId: 'prp_x' }, {
    app: { getTaskPublicationDraft } as unknown as AppContract, actorId: 'viewer', saveApp: vi.fn(),
  });
};

describe('MCP errors name the argument and the tool that fixes it', () => {
  it('adds the argument and next tool to the text and structured error', async () => {
    const result = await call(new DomainError('CONFLICT', 'The saved roadmap draft is at revision 3, not 2.', { argument: 'expectedRevision', nextTool: 'tanduna.task_plans.get_draft' }));
    expect(result?.isError).toBe(true);
    expect(result?.content[0]).toEqual({ type: 'text', text: 'CONFLICT: The saved roadmap draft is at revision 3, not 2. Argument: expectedRevision; tanduna.task_plans.get_draft gives a valid value.' });
    expect(result?.structuredContent).toMatchObject({ error: { code: 'CONFLICT', argument: 'expectedRevision', nextTool: 'tanduna.task_plans.get_draft', recovery: expect.stringContaining('Fix expectedRevision with a value from tanduna.task_plans.get_draft') } });
  });

  it('keeps not-found errors generic, without any hint that would tell which lookup failed', async () => {
    const result = await call(new DomainError('NOT_FOUND', 'Private poll title', { argument: 'proposalId', nextTool: 'tanduna.proposals.list' }));
    const text = JSON.stringify(result);
    expect(text).not.toContain('Private poll title');
    expect(result?.content[0]).toMatchObject({ text: 'NOT_FOUND: The requested project or item is unavailable to this Tanduna user.' });
    expect(text).not.toContain('proposalId');
    expect(text).not.toContain('tanduna.proposals.list');
  });

  it('leaves errors without a hint unchanged and drops unknown tool names', async () => {
    const plain = await call(new DomainError('INVALID_STATE', 'Something else'));
    expect(plain?.content[0]).toMatchObject({ text: 'INVALID_STATE: Something else' });
    expect(plain?.structuredContent).not.toHaveProperty('error.argument');
    expect(domainErrorHint({ argument: 'taskId', nextTool: 'tanduna.not_a_tool' })).toEqual({ argument: 'taskId' });
    expect(domainErrorHint({ nextTool: 'tanduna.tasks.list' })).toEqual({});
  });

  it('names only tools that exist in every server planning error', () => {
    const root = path.resolve(__dirname, '../../../packages/server/src');
    const files = readdirSync(root, { recursive: true }).map(String).filter((file) => file.endsWith('.ts'));
    const named = new Set<string>();
    for (const file of files) {
      for (const call of readFileSync(path.join(root, file), 'utf8').matchAll(/(?:planningError|invalid)\(([\s\S]*?)\);/g))
        for (const tool of call[1]!.matchAll(/'(tanduna\.[a-z_]+\.[a-z_]+)'/g)) named.add(tool[1]!);
    }
    expect(named.size).toBeGreaterThan(10);
    const known = new Set(TANDUNA_MCP_TOOLS.map((tool) => tool.name));
    expect([...named].filter((tool) => !known.has(tool))).toEqual([]);
  });
});
