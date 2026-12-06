import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MultiplayerApp, loadDatabase, persistDatabase, type ProjectCampaignContentSnapshot, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { docsFullMarkdown } from '../lib/docs-reference';

const name = 'tanduna.projects.update_story';
const content: ProjectCampaignContentSnapshot = {
  descriptionMarkdown: 'A saved introduction.\r\n  Preserve its indentation.',
  storySections: [{ heading: 'Vision', bodyMarkdown: 'Build together.' }, { heading: 'First milestone', bodyMarkdown: 'A proposed milestone, not completed work.' }],
  links: [{ label: 'Planning reference', url: 'https://example.com/planning' }],
};

async function fixture(save?: (app: MultiplayerApp) => Promise<void>) {
  const app = new MultiplayerApp();
  await app.createSeedUser({ id: 'story_owner', email: 'story-owner@local.test', username: 'story_owner', displayName: 'Story fixture owner', password: 'password123' });
  const project = await app.createSeedProject('story_owner', { name: 'Story fixture', slug: 'story-fixture', tagline: 'Local only', descriptionMarkdown: 'Original story', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
  const persist = vi.fn(async () => { if (save) await save(app); });
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: persist, resolveActor: async () => ({ id: 'story_owner' }) as User });
  const call = async (tool: string, args: object) => {
    const response = await POST(new Request('https://tanduna.test/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'story-fixture', method: 'tools/call', params: { name: tool, arguments: args } }) }));
    expect(response.status).toBe(200);
    return (await response.json()).result;
  };
  const expected = { descriptionMarkdown: project.descriptionMarkdown, storySections: null, links: null };
  return { app, project, persist, call, expected };
}

describe('ordinary MCP public campaign story', () => {
  it('advertises the complete replacement and stale-snapshot contract in endpoint and generated docs', () => {
    const tool = TANDUNA_MCP_TOOLS.find(tool => tool.name === name)!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: false });
    expect(tool.inputSchema.required).toEqual(['projectSlug', 'expected', 'content']);
    expect(tool.description).toContain('stale snapshot');
    expect(docsFullMarkdown()).toContain('### tanduna.projects.update_story');
  });

  it('saves agreed text and ordered metadata durably, then reads the same values through projects.get', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'tanduna-mcp-story-'));
    const file = path.join(directory, 'app.json');
    try {
      const { app, project, call, expected, persist } = await fixture(app => persistDatabase(app.db, file));
      const result = await call(name, { projectSlug: project.slug, expected, content });
      expect(result.isError).toBe(false);
      expect(result.structuredContent.campaign.project.descriptionMarkdown).toBe(content.descriptionMarkdown);
      expect(result.structuredContent.campaign.storySections).toEqual(content.storySections);
      const read = await call('tanduna.projects.get', { projectSlug: project.slug });
      expect(read.structuredContent.project.descriptionMarkdown).toBe(content.descriptionMarkdown);
      expect(read.structuredContent.campaign.links).toEqual(content.links);
      expect(persist).toHaveBeenCalledTimes(1);
      const restored = new MultiplayerApp(await loadDatabase(file));
      const stored = await restored.getProjectCampaignContent(project.slug, 'story_owner');
      expect(stored.project.descriptionMarkdown).toBe(content.descriptionMarkdown);
      expect(stored.storySections).toEqual(content.storySections);
      expect(stored.links).toEqual(content.links);
      expect(app.db.projects[0]).toMatchObject({ id: project.id, slug: project.slug, licenseSpdx: null, coverObjectKey: null });
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it('rejects stale edits without overwriting the newer saved story or persisting a rejected result', async () => {
    const { app, project, call, expected, persist } = await fixture();
    expect((await call(name, { projectSlug: project.slug, expected, content })).isError).toBe(false);
    const stale = await call(name, { projectSlug: project.slug, expected, content: { ...content, descriptionMarkdown: 'Stale replacement' } });
    expect(stale.isError).toBe(true);
    expect(stale.content[0].text).toContain('CONFLICT');
    expect((await app.getProjectCampaignContent(project.slug, 'story_owner')).project.descriptionMarkdown).toBe(content.descriptionMarkdown);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('clears nullable metadata and preserves an intentionally empty description', async () => {
    const { project, call, expected } = await fixture();
    await call(name, { projectSlug: project.slug, expected, content });
    const cleared = await call(name, { projectSlug: project.slug, expected: content, content: { descriptionMarkdown: '', storySections: null, links: [] } });
    expect(cleared.isError).toBe(false);
    expect(cleared.structuredContent.campaign).toMatchObject({ project: { descriptionMarkdown: '' }, storySections: null, links: [] });
  });

  it('rejects invalid or unrelated fields without changing the existing story', async () => {
    const { app, project, call, expected, persist } = await fixture();
    for (const changed of [{ ...content, links: [{ label: 'Bad link', url: 'not-a-url' }] }, { ...content, coverObjectKey: 'unrelated' }, { ...content, storySections: [{ heading: '', bodyMarkdown: 'Blank heading' }] }]) {
      expect((await call(name, { projectSlug: project.slug, expected, content: changed })).isError).toBe(true);
    }
    expect(persist).not.toHaveBeenCalled();
    expect((await app.getProjectCampaignContent(project.slug, 'story_owner')).project.descriptionMarkdown).toBe(expected.descriptionMarkdown);
  });

  it('does not report success when file persistence fails after the application call', async () => {
    const { project, call, expected } = await fixture(async () => { throw new Error('Local fixture disk unavailable'); });
    const result = await call(name, { projectSlug: project.slug, expected, content });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: { code: 'OUTCOME_UNKNOWN' } });
    expect(result.content[0].text).toContain('may already have been saved');
  });
});
