import { describe, expect, it, vi } from 'vitest';
import { createMemoryObjectStore, type ObjectStore } from '@multiplayer/storage';
import type { Project } from '../src/models.js';
import { resolveProjectCampaignContent } from '../src/project-campaign.js';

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

const noMetadata = { coverAltText: null, links: null, storySections: null };

describe('project campaign cover', () => {
  it('does not resolve or invent a cover for a project without one', async () => {
    const signedUrl = vi.fn<ObjectStore['signedUrl']>();

    await expect(resolveProjectCampaignContent(project(), noMetadata, storage(signedUrl))).resolves.toEqual({
      project: project(),
      cover: null,
      links: null,
      storySections: null,
    });
    expect(signedUrl).not.toHaveBeenCalled();
  });

  it('returns null for present and missing keys with the real memory adapter', async () => {
    const key = 'projects/field-atlas/cover.webp';
    const memory = createMemoryObjectStore();
    await memory.put(key, new Uint8Array([1]), 'image/webp');

    for (const coverObjectKey of [key, 'projects/field-atlas/missing.webp']) {
      await expect(
        resolveProjectCampaignContent(project({ coverObjectKey }), noMetadata, memory),
      ).resolves.toMatchObject({ cover: null });
    }
  });

  it('does not trust an absolute signed URL when the object does not exist', async () => {
    const signedUrl = vi.fn(async () => 'https://media.example.test/missing.webp');

    await expect(
      resolveProjectCampaignContent(
        project({ coverObjectKey: 'projects/field-atlas/missing.webp' }),
        noMetadata,
        storage(signedUrl, null),
      ),
    ).resolves.toMatchObject({ cover: null });
    expect(signedUrl).not.toHaveBeenCalled();
  });
});
