import { DomainError } from '@multiplayer/domain';
import type { ObjectStore } from '@multiplayer/storage';
import type {
  Project,
  ProjectCampaignLink,
  ProjectCampaignStorySection,
} from './models.js';
import type { ProjectCampaignContentView } from './query-types.js';

export interface StoredProjectCampaignMetadata {
  coverAltText: unknown;
  links: unknown;
  storySections: unknown;
}

const COVER_URL_TTL_SECONDS = 60 * 60;

/**
 * The current memory adapter emits an internal memory: URL and the local adapter
 * emits /api/v1/objects/..., but the web app has no handler for that path. Neither
 * value is public campaign media. A local object-serving route or an adapter that
 * returns a browser-usable absolute HTTP(S) URL is a prerequisite for local covers.
 */
function browserCoverUrl(value: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  return value;
}

function optionalText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new DomainError('INVALID_STATE', `Invalid project campaign ${field}`);
  }
  return value;
}

function nonEmptyText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError('INVALID_STATE', `Invalid project campaign ${field}`);
  }
  return value;
}

function sourceUrl(value: unknown): string {
  const url = nonEmptyText(value, 'link URL');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new DomainError('INVALID_STATE', 'Invalid project campaign link URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new DomainError('INVALID_STATE', 'Invalid project campaign link URL');
  }
  return url;
}

function linksFromUnknown(value: unknown): ProjectCampaignLink[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) {
    throw new DomainError('INVALID_STATE', 'Invalid project campaign links');
  }
  return value.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new DomainError('INVALID_STATE', 'Invalid project campaign link');
    }
    const row = item as Record<string, unknown>;
    return {
      label: nonEmptyText(row.label, 'link label'),
      url: sourceUrl(row.url),
    };
  });
}

function storySectionsFromUnknown(value: unknown): ProjectCampaignStorySection[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) {
    throw new DomainError('INVALID_STATE', 'Invalid project campaign story sections');
  }
  return value.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new DomainError('INVALID_STATE', 'Invalid project campaign story section');
    }
    const row = item as Record<string, unknown>;
    return {
      heading: nonEmptyText(row.heading, 'story heading'),
      bodyMarkdown: nonEmptyText(row.bodyMarkdown, 'story body'),
    };
  });
}

export async function resolveProjectCampaignContent(
  project: Project,
  metadata: StoredProjectCampaignMetadata,
  storage: ObjectStore,
): Promise<ProjectCampaignContentView> {
  let cover: ProjectCampaignContentView['cover'] = null;
  if (project.coverObjectKey !== null) {
    try {
      // ObjectStore has no metadata-only existence check. get() is therefore the
      // only current evidence that the key names a real image, although it reads
      // the bytes. A future remote adapter should add a head/exists capability
      // before this path is used for large campaign covers.
      const object = await storage.get(project.coverObjectKey);
      if (object === null || !object.contentType.startsWith('image/')) {
        return {
          project,
          cover: null,
          links: linksFromUnknown(metadata.links),
          storySections: storySectionsFromUnknown(metadata.storySections),
        };
      }
      const url = browserCoverUrl(
        await storage.signedUrl(project.coverObjectKey, COVER_URL_TTL_SECONDS),
      );
      if (url !== null) {
        cover = { url, altText: optionalText(metadata.coverAltText, 'cover alt text') };
      }
    } catch {
      // A stale key or an adapter without URL resolution is not public media.
      cover = null;
    }
  }

  return {
    project,
    cover,
    links: linksFromUnknown(metadata.links),
    storySections: storySectionsFromUnknown(metadata.storySections),
  };
}
