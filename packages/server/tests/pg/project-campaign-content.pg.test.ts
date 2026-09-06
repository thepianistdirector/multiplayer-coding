import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalObjectStore, type ObjectStore } from '@multiplayer/storage';
import { defaultAdapters } from '../../src/app.js';
import { PgApp } from '../../src/pg/app.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

function storage(signedUrl: ObjectStore['signedUrl']): ObjectStore {
  return {
    async put() {
      throw new Error('not used');
    },
    async get() {
      return { bytes: new Uint8Array([1]), contentType: 'image/webp' };
    },
    signedUrl,
  };
}

describe.skipIf(!PG_ENABLED)('project campaign content pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owner',
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('returns legacy nulls and the authored campaign projection with exact ordering and text', async () => {
    const legacy = await harness.app.createSeedProject('usr_owner', projectInput('legacy-atlas'));
    await expect(harness.app.getProjectCampaignContent('legacy-atlas', null)).resolves.toEqual({
      project: legacy,
      cover: null,
      links: null,
      storySections: null,
    });

    const authored = await harness.app.createSeedProject(
      'usr_owner',
      projectInput('field-atlas', {
        name: 'Field Atlas',
        descriptionMarkdown: 'Legacy project description.',
        category: 'civic',
      }),
    );
    const links = [
      { label: 'Project site', url: 'https://field-atlas.example/' },
      { label: 'Source code', url: 'https://github.com/example/field-atlas' },
    ];
    const storySections = [
      { heading: 'Why this exists', bodyMarkdown: 'First line.\n\nSecond line.' },
      { heading: 'What is available', bodyMarkdown: '- Survey schema\n- Mapping client' },
    ];
    await harness.owner.query(
      `UPDATE projects
       SET cover_object_key = $2,
           cover_alt_text = $3,
           campaign_links = $4::jsonb,
           campaign_story_sections = $5::jsonb
       WHERE id = $1`,
      [
        authored.id,
        'projects/field-atlas/cover.webp',
        'Volunteers marking sites on a field map',
        JSON.stringify(links),
        JSON.stringify(storySections),
      ],
    );
    const signedUrl = vi.fn(
      async (key: string, ttl: number) => `https://media.example.test/${key}?ttl=${ttl}`,
    );
    const app = new PgApp({
      pool: harness.app.pool,
      servicePool: harness.app.servicePool,
      adapters: { ...defaultAdapters(), storage: storage(signedUrl) },
    });

    await expect(app.getProjectCampaignContent('field-atlas', null)).resolves.toEqual({
      project: { ...authored, coverObjectKey: 'projects/field-atlas/cover.webp' },
      cover: {
        url: 'https://media.example.test/projects/field-atlas/cover.webp?ttl=3600',
        altText: 'Volunteers marking sites on a field map',
      },
      links,
      storySections,
    });
    expect(signedUrl).toHaveBeenCalledExactlyOnceWith('projects/field-atlas/cover.webp', 3600);
  });

  it('returns null for a present real local object until a web media route exists', async () => {
    const authored = await harness.app.createSeedProject('usr_owner', projectInput('missing-cover'));
    const key = 'projects/missing-cover/cover.webp';
    await harness.owner.query(
      'UPDATE projects SET cover_object_key = $2, cover_alt_text = $3 WHERE id = $1',
      [authored.id, key, 'Unavailable cover'],
    );
    const root = await mkdtemp(path.join(tmpdir(), 't005-pg-local-cover-'));
    try {
      const local = createLocalObjectStore(root);
      await local.put(key, new Uint8Array([1, 2, 3]), 'image/webp');
      const app = new PgApp({
        pool: harness.app.pool,
        servicePool: harness.app.servicePool,
        adapters: { ...defaultAdapters(), storage: local },
      });

      await expect(app.getProjectCampaignContent('missing-cover', null)).resolves.toMatchObject({
        cover: null,
        links: null,
        storySections: null,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
