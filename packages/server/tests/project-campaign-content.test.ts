import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createLocalObjectStore,
  createMemoryObjectStore,
  type ObjectStore,
} from '@multiplayer/storage';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { emptyDatabase, type Project } from '../src/models.js';

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'prj_campaign',
    organizationId: null,
    ownerUserId: 'usr_owner',
    slug: 'field-atlas',
    name: 'Field Atlas',
    tagline: 'Map community field work.',
    descriptionMarkdown: 'Legacy project description.',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
    status: 'ACTIVE',
    licenseSpdx: 'MIT',
    coverObjectKey: null,
    category: 'civic',
    createdAt: 100,
    archivedAt: null,
    ...overrides,
  };
}

function storage(
  signedUrl: ObjectStore['signedUrl'],
  object: Awaited<ReturnType<ObjectStore['get']>> = {
    bytes: new Uint8Array([1]),
    contentType: 'image/webp',
  },
): ObjectStore {
  return {
    async put() {
      throw new Error('not used');
    },
    async get() {
      return object;
    },
    signedUrl,
  };
}

describe('file project campaign content', () => {
  it('keeps legacy campaign fields null without resolving or inventing a cover', async () => {
    const db = emptyDatabase();
    db.projects.push(project());
    const signedUrl = vi.fn<ObjectStore['signedUrl']>();
    const app = new MultiplayerApp(db, { ...defaultAdapters(), storage: storage(signedUrl) });

    const result = await app.getProjectCampaignContent('field-atlas', null);

    expect(result).toEqual({
      project: { ...project(), betaFree: true },
      cover: null,
      links: null,
      storySections: null,
    });
    expect(signedUrl).not.toHaveBeenCalled();
  });

  it('round-trips authored links and story text and resolves only the saved cover key', async () => {
    const links = [
      { label: 'Project site', url: 'https://field-atlas.example/' },
      { label: 'Source code', url: 'https://github.com/example/field-atlas' },
    ];
    const storySections = [
      { heading: 'Why this exists', bodyMarkdown: 'First line.\n\nSecond line.' },
      { heading: 'What is available', bodyMarkdown: '- Survey schema\n- Mapping client' },
    ];
    const db = emptyDatabase();
    db.projects.push(project({ coverObjectKey: 'projects/field-atlas/cover.webp' }));
    db.projectCampaignContents.push({
      projectId: 'prj_campaign',
      coverAltText: 'Volunteers marking sites on a field map',
      links,
      storySections,
    });
    const signedUrl = vi.fn(
      async (key: string, ttl: number) => `https://media.example.test/${key}?ttl=${ttl}`,
    );
    const adapters = { ...defaultAdapters(), storage: storage(signedUrl) };
    const app = new MultiplayerApp(db, adapters);
    const resumed = new MultiplayerApp(await app.snapshot(), adapters);

    const result = await resumed.getProjectCampaignContent('field-atlas', null);

    expect(result).toEqual({
      project: { ...project({ coverObjectKey: 'projects/field-atlas/cover.webp' }), betaFree: true },
      cover: {
        url: 'https://media.example.test/projects/field-atlas/cover.webp?ttl=3600',
        altText: 'Volunteers marking sites on a field map',
      },
      links,
      storySections,
    });
    expect(signedUrl).toHaveBeenCalledExactlyOnceWith('projects/field-atlas/cover.webp', 3600);
  });

  it('rejects a present real local object because no web media route serves its URL', async () => {
    const db = emptyDatabase();
    const key = 'projects/field-atlas/cover.webp';
    db.projects.push(project({ coverObjectKey: key }));
    const root = await mkdtemp(path.join(tmpdir(), 't005-local-cover-'));
    try {
      const local = createLocalObjectStore(root);
      await local.put(key, new Uint8Array([1, 2, 3]), 'image/webp');
      expect(await local.get(key)).not.toBeNull();
      expect(await local.signedUrl(key, 3600)).toBe(
        '/api/v1/objects/projects%2Ffield-atlas%2Fcover.webp',
      );
      const app = new MultiplayerApp(db, { ...defaultAdapters(), storage: local });

      await expect(app.getProjectCampaignContent('field-atlas', null)).resolves.toMatchObject({
        cover: null,
        links: null,
        storySections: null,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('returns null for present and missing keys with the real memory adapter', async () => {
    const db = emptyDatabase();
    const key = 'projects/field-atlas/cover.webp';
    db.projects.push(project({ coverObjectKey: key }));
    const memory = createMemoryObjectStore();
    await memory.put(key, new Uint8Array([1]), 'image/webp');
    const app = new MultiplayerApp(db, {
      ...defaultAdapters(),
      storage: memory,
    });

    await expect(app.getProjectCampaignContent('field-atlas', null)).resolves.toMatchObject({
      cover: null,
    });

    db.projects[0]!.coverObjectKey = 'projects/field-atlas/missing.webp';
    await expect(app.getProjectCampaignContent('field-atlas', null)).resolves.toMatchObject({
      cover: null,
    });
  });

  it('does not trust an absolute signed URL when the object does not exist', async () => {
    const db = emptyDatabase();
    db.projects.push(project({ coverObjectKey: 'projects/field-atlas/missing.webp' }));
    const signedUrl = vi.fn(async () => 'https://media.example.test/missing.webp');
    const app = new MultiplayerApp(db, {
      ...defaultAdapters(),
      storage: storage(signedUrl, null),
    });

    await expect(app.getProjectCampaignContent('field-atlas', null)).resolves.toMatchObject({
      cover: null,
    });
    expect(signedUrl).not.toHaveBeenCalled();
  });
});
