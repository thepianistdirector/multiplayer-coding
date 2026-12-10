import { type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { docsFullMarkdown } from '../lib/docs-reference';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

const roadmap = {
  vision: 'Every family can repair its own tools.',
  horizons: [{ label: '5 years', summary: 'A repair commons in every town.', goals: ['1,000 towns'] }],
  quarters: [{ label: 'Q1 · Dec 2026 – Feb 2027', status: 'now', theme: 'First repair kit', summary: '', goals: ['Ship the kit'] }],
};

async function fixture(actor = 'roadmap_owner') {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'roadmap_owner', email: 'roadmap-owner@local.test', username: 'roadmap_owner', displayName: 'Roadmap owner', password: 'password123' });
  await app.createSeedUser({ id: 'roadmap_guest', email: 'roadmap-guest@local.test', username: 'roadmap_guest', displayName: 'Roadmap guest', password: 'password123' });
  const project = await app.createSeedProject('roadmap_owner', { name: 'Roadmap fixture', slug: 'roadmap-fixture', tagline: 'Local only', descriptionMarkdown: 'Roadmap', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
  const persist = vi.fn(async () => {});
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: persist, resolveActor: async () => ({ id: actor }) as User });
  const call = async (tool: string, args: object) => {
    const response = await POST(new Request('https://tanduna.test/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'roadmap-fixture', method: 'tools/call', params: { name: tool, arguments: args } }) }));
    expect(response.status).toBe(200);
    return (await response.json()).result;
  };
  return { project, persist, call };
}

describe('MCP project roadmap', () => {
  it('advertises the roadmap change with its required fields in the endpoint and the docs', () => {
    const tool = TANDUNA_MCP_TOOLS.find((item) => item.name === 'tanduna.projects.update')!;
    type Node = { required: string[]; properties: Record<string, Node>; anyOf: Node[]; items: Node };
    const change = (tool.inputSchema as unknown as Node).properties.roadmap!;
    expect(change.required).toEqual(['expectedUpdatedAt', 'content']);
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(docsFullMarkdown()).toContain('### tanduna.projects.update');
    // An empty quarter summary is valid input; the advertised schema must not reject it.
    const quarter = change.properties.content!.anyOf[0]!.properties.quarters!.items.properties.summary;
    expect(quarter).toEqual(expect.not.objectContaining({ minLength: expect.anything() }));
  });

  it('saves the roadmap, returns it from projects.get and rejects a stale token', async () => {
    const { project, call, persist } = await fixture();
    expect((await call('tanduna.projects.get', { projectSlug: project.slug })).structuredContent.roadmap).toEqual({ roadmap: null, updatedAt: null });
    const saved = await call('tanduna.projects.update', { projectSlug: project.slug, roadmap: { expectedUpdatedAt: null, content: roadmap } });
    expect(saved.isError).toBe(false);
    expect(saved.structuredContent.roadmap.roadmap).toEqual(roadmap);
    expect(persist).toHaveBeenCalled();
    const read = (await call('tanduna.projects.get', { projectSlug: project.slug })).structuredContent.roadmap;
    expect(read).toEqual(saved.structuredContent.roadmap);
    const stale = await call('tanduna.projects.update', { projectSlug: project.slug, roadmap: { expectedUpdatedAt: null, content: roadmap } });
    expect(stale.isError).toBe(true);
  });

  it('refuses a guest and a malformed roadmap without saving', async () => {
    const guest = await fixture('roadmap_guest');
    expect((await guest.call('tanduna.projects.update', { projectSlug: guest.project.slug, roadmap: { expectedUpdatedAt: null, content: roadmap } })).isError).toBe(true);
    const owner = await fixture();
    const bad = await owner.call('tanduna.projects.update', { projectSlug: owner.project.slug, roadmap: { expectedUpdatedAt: null, content: { ...roadmap, quarters: [{ ...roadmap.quarters[0], status: 'soon' }] } } });
    expect(bad.isError).toBe(true);
    expect((await owner.call('tanduna.projects.get', { projectSlug: owner.project.slug })).structuredContent.roadmap).toEqual({ roadmap: null, updatedAt: null });
  });
});
