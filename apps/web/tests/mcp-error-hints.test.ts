import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { callTandunaMcpTool, domainErrorHint, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

const call = (error: DomainError) => {
  const getScopedTask = vi.fn().mockRejectedValue(error);
  return callTandunaMcpTool('tanduna.quests.get', { projectSlug: 'project', questId: 'tsk_x' }, {
    app: { getScopedTask } as unknown as AppContract, actorId: 'viewer', saveApp: vi.fn(),
  });
};

describe('MCP errors name the argument and the tool that fixes it', () => {
  it('adds the argument and next tool to the text and structured error', async () => {
    const result = await call(new DomainError('CONFLICT', 'The quest is at revision 3, not 2.', { argument: 'expectedRevision', nextTool: 'tanduna.quests.get' }));
    expect(result?.isError).toBe(true);
    expect(result?.content[0]).toEqual({ type: 'text', text: 'CONFLICT: The quest is at revision 3, not 2. Argument: expectedRevision; tanduna.quests.get gives a valid value.' });
    expect(result?.structuredContent).toMatchObject({ error: { code: 'CONFLICT', argument: 'expectedRevision', nextTool: 'tanduna.quests.get', recovery: expect.stringContaining('Fix expectedRevision with a value from tanduna.quests.get') } });
  });

  it('keeps not-found errors generic, without any hint that would tell which lookup failed', async () => {
    const result = await call(new DomainError('NOT_FOUND', 'Private quest title', { argument: 'questRef', nextTool: 'tanduna.quests.list' }));
    const text = JSON.stringify(result);
    expect(text).not.toContain('Private quest title');
    expect(result?.content[0]).toMatchObject({ text: 'NOT_FOUND: The requested project or item is unavailable to this Tanduna user.' });
    expect(text).not.toContain('questRef');
    expect(text).not.toContain('tanduna.quests.list');
  });

  it('leaves errors without a hint unchanged and drops unknown tool names', async () => {
    const plain = await call(new DomainError('INVALID_STATE', 'Something else'));
    expect(plain?.content[0]).toMatchObject({ text: 'INVALID_STATE: Something else' });
    expect(plain?.structuredContent).not.toHaveProperty('error.argument');
    expect(domainErrorHint({ argument: 'questId', nextTool: 'tanduna.not_a_tool' })).toEqual({ argument: 'questId' });
    expect(domainErrorHint({ nextTool: 'tanduna.quests.list' })).toEqual({});
  });

  it('names only tools that exist in every server planning error', () => {
    const root = path.resolve(__dirname, '../../../packages/server/src');
    const files = readdirSync(root, { recursive: true }).map(String).filter((file) => file.endsWith('.ts'));
    const known = new Set(TANDUNA_MCP_TOOLS.map((tool) => tool.name));
    const named = new Set<string>();
    const dangling: string[] = [];
    for (const file of files) {
      for (const call of readFileSync(path.join(root, file), 'utf8').matchAll(/(?:planningError|invalid)\(([\s\S]*?)\);/g))
        for (const tool of call[1]!.matchAll(/'(tanduna\.[a-z_]+\.[a-z_]+)'/g)) {
          const name = tool[1]!;
          named.add(name);
          // Nothing calls plan review any more; its server files keep their old hints until they are deleted.
          const retired = file.includes('task-publication') && /^tanduna\.(proposals|task_publications|task_plans)\./.test(name);
          if (!known.has(name) && !retired) dangling.push(`${file}: ${name}`);
        }
    }
    // The scan must be finding every hint, or the check below passes on nothing.
    expect([...named].sort()).toEqual([
      'tanduna.projects.get',
      'tanduna.proposals.create',
      'tanduna.proposals.get',
      'tanduna.proposals.list',
      'tanduna.quests.create',
      'tanduna.quests.get',
      'tanduna.quests.list',
      'tanduna.task_plans.get_draft',
      'tanduna.task_plans.save_draft',
      'tanduna.task_publications.get',
    ]);
    expect(dangling).toEqual([]);
  });
});
