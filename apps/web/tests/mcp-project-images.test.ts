import { type ProjectRepositoryConnection, type User } from '@multiplayer/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { fetchRepositoryImage, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { docsFullMarkdown } from '../lib/docs-reference';
import { createTestApp, insertTestRow } from '../../../packages/server/tests/helpers/test-app';

// The 1×1 PNG fixture the media service tests use; images are told apart by id and alt text.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

async function fixture(actor = 'image_owner') {
  const app = await createTestApp();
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
  it('advertises the image changes in the endpoint and the generated docs', () => {
    const tool = TANDUNA_MCP_TOOLS.find((item) => item.name === 'tanduna.projects.update')!;
    const properties = tool.inputSchema.properties as Record<string, { required: string[]; properties: object; oneOf?: unknown }>;
    const add = properties.addImage!;
    expect(add.required).toEqual(['contentType', 'altText']);
    expect(Object.keys(add.properties)).toEqual(expect.arrayContaining(['imageUrl', 'imageBase64']));
    expect(add.oneOf).toEqual([
      { required: ['imageUrl'], not: { required: ['imageBase64'] } },
      { required: ['imageBase64'], not: { required: ['imageUrl'] } },
    ]);
    expect(properties.removeImage!.required).toEqual(['imageId']);
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(docsFullMarkdown()).toContain('"addImage"');
  });

  it('adds images in order, puts a cover first, lists them in projects.get and removes one', async () => {
    const { app, project, call, persist } = await fixture();
    const first = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageBase64: PNG, contentType: 'image/png', altText: 'A board of open quests' } });
    expect(first.isError).toBe(false);
    const cover = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageBase64: PNG, contentType: 'image/png', altText: 'Wide cover scene', caption: 'Cover', cover: true } });
    expect(cover.isError).toBe(false);
    const emptyCaption = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageBase64: PNG, contentType: 'image/png', altText: 'Diagram 🧭', caption: '' } });
    expect(emptyCaption.structuredContent.image).toMatchObject({ caption: '', position: 2 });
    await call('tanduna.projects.update', { projectSlug: project.slug, removeImage: { imageId: emptyCaption.structuredContent.image.id } });
    expect(cover.structuredContent.images.map((image: { altText: string }) => image.altText)).toEqual(['Wide cover scene', 'A board of open quests']);
    expect(cover.structuredContent.image).toMatchObject({ position: 0, caption: 'Cover', contentType: 'image/png', url: `/api/v1/project-media/${cover.structuredContent.image.id}` });

    const read = await call('tanduna.projects.get', { projectSlug: project.slug });
    expect(read.structuredContent.images.map((image: { id: string }) => image.id)).toEqual(cover.structuredContent.images.map((image: { id: string }) => image.id));
    expect((await app.listProjectMedia(project.slug, null))[0]?.altText).toBe('Wide cover scene');

    const removed = await call('tanduna.projects.update', { projectSlug: project.slug, removeImage: { imageId: cover.structuredContent.image.id } });
    expect(removed.isError).toBe(false);
    expect(removed.structuredContent.images).toMatchObject([{ altText: 'A board of open quests', position: 0 }]);
    expect(persist).toHaveBeenCalledTimes(5);
  });

  it('rejects bad input and people who cannot configure the project, without saving', async () => {
    const owner = await fixture();
    const fake = await owner.call('tanduna.projects.update', { projectSlug: owner.project.slug, addImage: { imageBase64: Buffer.from('not a picture at all, just text bytes here').toString('base64'), contentType: 'image/png', altText: 'Fake' } });
    expect(fake.isError).toBe(true);
    const prefixed = await owner.call('tanduna.projects.update', { projectSlug: owner.project.slug, addImage: { imageBase64: `data:image/png;base64,${PNG}`, contentType: 'image/png', altText: 'Prefixed' } });
    expect(prefixed.isError).toBe(true);
    const missing = await owner.call('tanduna.projects.update', { projectSlug: owner.project.slug, removeImage: { imageId: 'no_such_image' } });
    expect(missing.isError).toBe(true);
    expect(owner.persist).not.toHaveBeenCalled();

    const guest = await fixture('image_guest');
    const denied = await guest.call('tanduna.projects.update', { projectSlug: guest.project.slug, addImage: { imageBase64: PNG, contentType: 'image/png', altText: 'Not mine' } });
    expect(denied.isError).toBe(true);
    expect(await guest.app.listProjectMedia(guest.project.slug, null)).toEqual([]);
    expect(await guest.app.listStagedProjectMedia('image_guest')).toEqual([]);
    expect(guest.persist).not.toHaveBeenCalled();
  });
});

const PNG_BYTES = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0));

async function connect(projectId: string) {
  const connection: ProjectRepositoryConnection = {
    id: 'repo_images', projectId, provider: 'github', installationId: 1, providerRepositoryId: '123',
    repositoryNodeId: 'R_1', ownerProviderId: '7', ownerNodeId: 'U_7', ownerLogin: 'octo', name: 'images',
    fullName: 'octo/images', htmlUrl: 'https://github.com/octo/images', defaultBranch: 'main', visibility: 'PUBLIC',
    licenseKey: 'mit', licenseName: 'MIT', licenseSpdx: 'MIT', licenseHtmlUrl: null, licensePath: 'LICENSE',
    connectedByUserId: 'image_owner', createdAt: 1, refreshedAt: 1,
  };
  await insertTestRow('repositories', connection);
}

describe('MCP project images from the connected repository', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('downloads a file of the connected repository, from a raw or blob link, and saves it', async () => {
    const { app, project, call } = await fixture();
    await connect(project.id);
    const fetched: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      fetched.push(url);
      expect(init.redirect).toBe('manual'); // Workers throw on redirect: 'error'
      return new Response(PNG_BYTES, { status: 200 });
    }));
    const raw = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageUrl: 'https://raw.githubusercontent.com/octo/images/main/docs/assets/cover.png', contentType: 'image/png', altText: 'Cover from the repo', cover: true } });
    expect(raw.isError).toBe(false);
    const blob = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageUrl: 'https://github.com/Octo/Images/blob/main/docs/assets/board.png', contentType: 'image/png', altText: 'Board from the repo' } });
    expect(blob.isError).toBe(false);
    expect(fetched).toEqual([
      'https://raw.githubusercontent.com/octo/images/main/docs/assets/cover.png',
      'https://raw.githubusercontent.com/Octo/Images/main/docs/assets/board.png',
    ]);
    expect(blob.structuredContent.images.map((image: { altText: string }) => image.altText)).toEqual(['Cover from the repo', 'Board from the repo']);
  });

  it('never fetches another host, another repository, a non-file path, or both inputs at once', async () => {
    const { app, project, call } = await fixture();
    await connect(project.id);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    for (const imageUrl of [
      'https://example.com/octo/images/main/a.png',
      'http://raw.githubusercontent.com/octo/images/main/a.png',
      'https://raw.githubusercontent.com/other/repo/main/a.png',
      'https://raw.githubusercontent.com/octo/images/main/a.png?token=x',
      'https://raw.githubusercontent.com:8443/octo/images/main/a.png',
      'https://user:pw@raw.githubusercontent.com/octo/images/main/a.png',
      'https://raw.githubusercontent.com/octo/images/main',
      'https://raw.githubusercontent.com/octo/images/main/%2e%2e/a.png',
      'https://github.com/octo/images/tree/main/a.png',
      'https://raw.githubusercontent.com:443/octo/images/main/a.png',
      'https://raw.githubusercontent.com/octo/images/main/a.png?',
      'https://raw.githubusercontent.com/octo/images/main/a.png#',
      'https://raw.githubusercontent.com/octo/images/main/%E0%A4%A.png',
    ]) {
      const result = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageUrl, contentType: 'image/png', altText: 'Refused' } });
      expect(result.isError, imageUrl).toBe(true);
    }
    const both = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageUrl: 'https://raw.githubusercontent.com/octo/images/main/a.png', imageBase64: PNG, contentType: 'image/png', altText: 'Both' } });
    expect(both.isError).toBe(true);
    const neither = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { contentType: 'image/png', altText: 'Neither' } });
    expect(neither.isError).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await app.listProjectMedia(project.slug, 'image_owner')).toEqual([]);
  });

  it('refuses without a connected repository, on a failed download, and above 3 MiB', async () => {
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', null)).rejects.toThrow('connected GitHub repository');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status: 404 })));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('HTTP 404');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://example.test/a.png' } })));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('HTTP 302');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('redirect'); }));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('Could not download');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(3 * 1024 * 1024 + 1), { status: 200 })));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('larger than 3 MiB');
    const cancelled: string[] = [];
    const watched = (label: string) => new ReadableStream<Uint8Array>({ pull: () => undefined, cancel: () => { cancelled.push(label); } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(watched('declared'), { status: 200, headers: { 'content-length': String(4 * 1024 * 1024) } })));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('larger than 3 MiB');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(watched('missing'), { status: 404 })));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('HTTP 404');
    expect(cancelled).toEqual(['declared', 'missing']);
    const broken = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(new Error('socket closed')) });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(broken, { status: 200 })));
    await expect(fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).rejects.toThrow('interrupted');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(PNG_BYTES, { status: 200 })));
    expect(await fetchRepositoryImage('https://raw.githubusercontent.com/octo/images/main/a.png', 'octo/images')).toEqual(PNG_BYTES);
    expect(await fetchRepositoryImage('https://RAW.githubusercontent.com/octo/images/main/a.png', 'octo/images')).toEqual(PNG_BYTES);
  });

  it('keeps the guest refusal when the image comes from a URL', async () => {
    const { app, project, call, persist } = await fixture('image_guest');
    await connect(project.id);
    const fetchSpy = vi.fn(async () => new Response(PNG_BYTES, { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    const result = await call('tanduna.projects.update', { projectSlug: project.slug, addImage: { imageUrl: 'https://raw.githubusercontent.com/octo/images/main/a.png', contentType: 'image/png', altText: 'Guest' } });
    expect(result.isError).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await app.listProjectMedia(project.slug, 'image_owner')).toEqual([]);
    expect(await app.listStagedProjectMedia('image_guest')).toEqual([]);
    expect(persist).not.toHaveBeenCalled();
  });
});
