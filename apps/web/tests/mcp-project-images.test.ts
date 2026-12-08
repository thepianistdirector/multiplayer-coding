import { MultiplayerApp, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { docsFullMarkdown } from '../lib/docs-reference';

// The 1×1 PNG fixture the media service tests use; images are told apart by id and alt text.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

async function fixture(actor = 'image_owner') {
  const app = new MultiplayerApp();
  await app.createSeedUser({ id: 'image_owner', email: 'image-owner@local.test', username: 'image_owner', displayName: 'Image fixture owner', password: 'password123' });
  await app.createSeedUser({ id: 'image_guest', email: 'image-guest@local.test', username: 'image_guest', displayName: 'Image fixture guest', password: 'password123' });
  const project = await app.createSeedProject('image_owner', { name: 'Image fixture', slug: 'image-fixture', tagline: 'Local only', descriptionMarkdown: 'Images', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
  const persist = vi.fn(async () => {});
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: persist, resolveActor: async () => ({ id: actor }) as User });
  const call = async (tool: string, args: object) => {
    const response = await POST(new Request('https://tanduna.test/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'image-fixture', method: 'tools/call', params: { name: tool, arguments: args } }) }));
    expect(response.status).toBe(200);
    return (await response.json()).result;
  };
  return { app, project, persist, call };
}

describe('MCP project images', () => {
  it('advertises the image tools in the endpoint and the generated docs', () => {
    const add = TANDUNA_MCP_TOOLS.find((tool) => tool.name === 'tanduna.projects.add_image')!;
    expect(add.inputSchema.required).toEqual(['projectSlug', 'imageBase64', 'contentType', 'altText']);
    expect(add.annotations).toMatchObject({ readOnlyHint: false });
    expect(TANDUNA_MCP_TOOLS.find((tool) => tool.name === 'tanduna.projects.remove_image')?.annotations).toMatchObject({ destructiveHint: true });
    expect(docsFullMarkdown()).toContain('### tanduna.projects.add_image');
  });

  it('adds images in order, puts a cover first, lists them in projects.get and removes one', async () => {
    const { app, project, call, persist } = await fixture();
    const first = await call('tanduna.projects.add_image', { projectSlug: project.slug, imageBase64: PNG, contentType: 'image/png', altText: 'A board of open quests' });
    expect(first.isError).toBe(false);
    const cover = await call('tanduna.projects.add_image', { projectSlug: project.slug, imageBase64: PNG, contentType: 'image/png', altText: 'Wide cover scene', caption: 'Cover', cover: true });
    expect(cover.isError).toBe(false);
    const emptyCaption = await call('tanduna.projects.add_image', { projectSlug: project.slug, imageBase64: PNG, contentType: 'image/png', altText: 'Diagram 🧭', caption: '' });
    expect(emptyCaption.structuredContent.image).toMatchObject({ caption: '', position: 2 });
    await call('tanduna.projects.remove_image', { projectSlug: project.slug, imageId: emptyCaption.structuredContent.image.id });
    expect(cover.structuredContent.images.map((image: { altText: string }) => image.altText)).toEqual(['Wide cover scene', 'A board of open quests']);
    expect(cover.structuredContent.image).toMatchObject({ position: 0, caption: 'Cover', contentType: 'image/png', url: `/api/v1/project-media/${cover.structuredContent.image.id}` });

    const read = await call('tanduna.projects.get', { projectSlug: project.slug });
    expect(read.structuredContent.images.map((image: { id: string }) => image.id)).toEqual(cover.structuredContent.images.map((image: { id: string }) => image.id));
    expect((await app.listProjectMedia(project.slug, null))[0]?.altText).toBe('Wide cover scene');

    const removed = await call('tanduna.projects.remove_image', { projectSlug: project.slug, imageId: cover.structuredContent.image.id });
    expect(removed.isError).toBe(false);
    expect(removed.structuredContent.images).toMatchObject([{ altText: 'A board of open quests', position: 0 }]);
    expect(persist).toHaveBeenCalledTimes(5);
  });

  it('rejects bad input and people who cannot configure the project, without saving', async () => {
    const owner = await fixture();
    const fake = await owner.call('tanduna.projects.add_image', { projectSlug: owner.project.slug, imageBase64: Buffer.from('not a picture at all, just text bytes here').toString('base64'), contentType: 'image/png', altText: 'Fake' });
    expect(fake.isError).toBe(true);
    const prefixed = await owner.call('tanduna.projects.add_image', { projectSlug: owner.project.slug, imageBase64: `data:image/png;base64,${PNG}`, contentType: 'image/png', altText: 'Prefixed' });
    expect(prefixed.isError).toBe(true);
    const missing = await owner.call('tanduna.projects.remove_image', { projectSlug: owner.project.slug, imageId: 'no_such_image' });
    expect(missing.isError).toBe(true);
    expect(owner.persist).not.toHaveBeenCalled();

    const guest = await fixture('image_guest');
    const denied = await guest.call('tanduna.projects.add_image', { projectSlug: guest.project.slug, imageBase64: PNG, contentType: 'image/png', altText: 'Not mine' });
    expect(denied.isError).toBe(true);
    expect(await guest.app.listProjectMedia(guest.project.slug, null)).toEqual([]);
    expect(await guest.app.listStagedProjectMedia('image_guest')).toEqual([]);
    expect(guest.persist).not.toHaveBeenCalled();
  });
});
