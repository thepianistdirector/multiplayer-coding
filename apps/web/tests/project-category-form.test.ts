import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type User } from '@multiplayer/server';
import { ProjectCategoryForm } from '../components/tanduna/ProjectCategoryForm';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { saveProjectCategory, type ProjectCategoryState } from '../lib/project-category-form';
import { createTestApp, type TestApp, testQuery } from '../../../packages/server/tests/helpers/test-app';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const LEGACY = '  tools, legacy  ';
const decode = (value: string) =>
  value.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The FormData a browser submits from the rendered form, with the person's typed category. */
function submitted(saved: string, typed: string): FormData {
  const html = renderToStaticMarkup(React.createElement(ProjectCategoryForm, { action: async (s: ProjectCategoryState) => s, slug: 'category-web', saved }));
  const data = new FormData();
  for (const match of html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)) data.set(match[1]!, decode(match[2]!));
  data.set('category', typed);
  return data;
}

async function fixture() {
  const app = await createTestApp();
  for (const id of ['owner', 'other'])
    await app.createSeedUser({ id, email: `${id}@category-web.test`, username: `category_web_${id}`, displayName: id, password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'Category web', slug: 'category-web', tagline: 'Fixture', descriptionMarkdown: 'Body', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT' });
  await testQuery('UPDATE projects SET category = $1 WHERE id = $2', [LEGACY, project.id]);
  return app;
}
const deps = (app: TestApp, actor: string, calls: string[]) => ({
  update: (input: Parameters<TestApp['updateProjectCategory']>[2]) => app.updateProjectCategory(actor, 'category-web', input),
  persist: async () => void calls.push('persist'),
  revalidate: () => void calls.push('revalidate'),
});

describe('category form', () => {
  it('carries a legacy category through the rendered form exactly and keeps the entry when another save won', async () => {
    const app = await fixture();
    expect(submitted(LEGACY, 'games').get('expected')).toBe(JSON.stringify(LEGACY));
    const opened = submitted(LEGACY, '  games ');
    await app.updateProjectCategory('owner', 'category-web', { expected: LEGACY, content: 'science' });
    const stale = await saveProjectCategory(opened, deps(app, 'owner', []));
    expect(stale).toMatchObject({ status: 'rejected', value: 'games', message: expect.stringContaining('changed the category') });
    expect((await app.getPublicProject('category-web', null)).category).toBe('science');
    const calls: string[] = [];
    expect(await saveProjectCategory(submitted('science', '  games '), deps(app, 'owner', calls))).toBeNull();
    expect(calls).toEqual(['persist', 'revalidate']);
    expect((await app.getPublicProject('category-web', null)).category).toBe('games');
  });

  it('saves over a legacy category with a lone line feed: the hidden field carries no raw line break', async () => {
    const app = await fixture();
    const legacy = 'tools\nlegacy';
    await testQuery('UPDATE projects SET category = $1 WHERE slug = $2', [legacy, 'category-web']);
    const data = submitted(legacy, 'games');
    expect(String(data.get('expected'))).not.toMatch(/[\r\n]/);
    expect(await saveProjectCategory(data, deps(app, 'owner', []))).toBeNull();
    expect((await app.getPublicProject('category-web', null)).category).toBe('games');
  });

  it('asks for a reload when the saved value is not a JSON string', async () => {
    const app = await fixture();
    const data = submitted(LEGACY, 'games');
    data.set('expected', LEGACY);
    expect(await saveProjectCategory(data, deps(app, 'owner', []))).toMatchObject({ status: 'rejected', value: 'games', message: expect.stringContaining('reload') });
  });

  it('keeps the entry when the text is refused or the person cannot edit', async () => {
    const app = await fixture();
    expect(await saveProjectCategory(submitted(LEGACY, '   '), deps(app, 'owner', []))).toMatchObject({ status: 'rejected', value: '' });
    expect(await saveProjectCategory(submitted(LEGACY, 'x'.repeat(101)), deps(app, 'owner', []))).toMatchObject({ status: 'rejected', value: 'x'.repeat(101) });
    expect(await saveProjectCategory(submitted(LEGACY, 'games'), deps(app, 'other', []))).toMatchObject({ status: 'rejected', message: expect.stringContaining('owner or admin') });
    expect((await app.getPublicProject('category-web', null)).category).toBe(LEGACY);
  });

  it('reads, sets and reads again through MCP with a legacy value', async () => {
    const app = await fixture();
    const saveApp = vi.fn(async () => {});
    const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp, resolveActor: async () => ({ id: 'owner' }) as User });
    const call = async (name: string, args: object) => {
      const response = await POST(new Request('https://tanduna.test/api/mcp', {
        method: 'POST',
        headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'category', method: 'tools/call', params: { name, arguments: args } }),
      }));
      return (await response.json()).result;
    };
    const read = await call('tanduna.projects.get', { projectSlug: 'category-web' });
    const expectedCategory = read.structuredContent.project.category;
    expect(expectedCategory).toBe(LEGACY);
    const stale = await call('tanduna.projects.update', { projectSlug: 'category-web', category: { expected: 'tools', content: 'games' } });
    expect(stale.isError).toBe(true);
    expect(saveApp).not.toHaveBeenCalled();
    const saved = await call('tanduna.projects.update', { projectSlug: 'category-web', category: { expected: expectedCategory, content: 'games' } });
    expect(saved.structuredContent).toEqual({ project: { slug: 'category-web', category: 'games' } });
    expect(saveApp).toHaveBeenCalledTimes(1);
    expect((await call('tanduna.projects.get', { projectSlug: 'category-web' })).structuredContent.project.category).toBe('games');
  });
});
