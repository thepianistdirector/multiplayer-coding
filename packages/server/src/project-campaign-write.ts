import { DomainError } from '@multiplayer/domain';
import type { ProjectCampaignLink, ProjectCampaignStorySection } from './models.js';

export interface ProjectCampaignContentSnapshot {
  descriptionMarkdown: string;
  storySections: ProjectCampaignStorySection[] | null;
  links: ProjectCampaignLink[] | null;
}
export interface UpdateProjectCampaignContentInput {
  expected: ProjectCampaignContentSnapshot;
  content: ProjectCampaignContentSnapshot;
}
export const PROJECT_CAMPAIGN_CONTENT_LIMITS = {
  descriptionCodepoints: 100_000,
  sections: 20,
  sectionHeadingCodepoints: 160,
  sectionBodyCodepoints: 20_000,
  links: 20,
  linkLabelCodepoints: 120,
  linkUrlCodepoints: 2048,
  aggregateUtf8Bytes: 300_000,
} as const;

function invalid(message: string): never { throw new DomainError('INVALID_INPUT', message); }
function object(value: unknown, keys: readonly string[], field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${field} must be an object`);
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.prototype.hasOwnProperty.call(record, key)) || Object.keys(record).some(key => !keys.includes(key))) invalid(`${field} has invalid fields`);
  return record;
}
function snapshot(value: unknown, expected: boolean): ProjectCampaignContentSnapshot {
  const row = object(value, ['descriptionMarkdown', 'storySections', 'links'], 'Campaign content');
  let bytes = 0;
  const text = (value: unknown, field: string, limit: number, nonblank = true): string => {
    if (typeof value !== 'string') invalid(`${field} must be text`);
    if (!expected) {
      const points = [...value];
      if (points.length > limit || (nonblank && !value.trim())) invalid(`${field} must contain ${nonblank ? '1' : '0'}–${limit} characters`);
      if (points.some(point => { const code = point.codePointAt(0)!; return code === 0 || (code >= 0xd800 && code <= 0xdfff); })) invalid(`${field} contains unsupported text`);
      bytes += new TextEncoder().encode(value).length;
      if (bytes > PROJECT_CAMPAIGN_CONTENT_LIMITS.aggregateUtf8Bytes) invalid('Campaign content must contain at most 300000 UTF-8 bytes');
    }
    return value;
  };
  const descriptionMarkdown = text(row.descriptionMarkdown, 'Description', PROJECT_CAMPAIGN_CONTENT_LIMITS.descriptionCodepoints, false);
  let storySections: ProjectCampaignStorySection[] | null = null;
  if (row.storySections !== null) {
    if (!Array.isArray(row.storySections) || (!expected && row.storySections.length > PROJECT_CAMPAIGN_CONTENT_LIMITS.sections)) invalid('Story sections must be null or an array of at most 20 sections');
    storySections = row.storySections.map(item => {
      const section = object(item, ['heading', 'bodyMarkdown'], 'Story section');
      return { heading: text(section.heading, 'Section heading', PROJECT_CAMPAIGN_CONTENT_LIMITS.sectionHeadingCodepoints), bodyMarkdown: text(section.bodyMarkdown, 'Section body', PROJECT_CAMPAIGN_CONTENT_LIMITS.sectionBodyCodepoints) };
    });
  }
  let links: ProjectCampaignLink[] | null = null;
  if (row.links !== null) {
    if (!Array.isArray(row.links) || (!expected && row.links.length > PROJECT_CAMPAIGN_CONTENT_LIMITS.links)) invalid('Links must be null or an array of at most 20 links');
    links = row.links.map(item => {
      const link = object(item, ['label', 'url'], 'Campaign link');
      const label = text(link.label, 'Link label', PROJECT_CAMPAIGN_CONTENT_LIMITS.linkLabelCodepoints);
      const url = text(link.url, 'Link URL', PROJECT_CAMPAIGN_CONTENT_LIMITS.linkUrlCodepoints);
      if (!expected) {
        let parsed: URL;
        try { parsed = new URL(url); } catch { invalid('Link URL must be an absolute HTTP(S) URL'); }
        if (!/^https?:\/\//i.test(url) || !['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) invalid('Link URL must be an absolute HTTP(S) URL');
      }
      return { label, url };
    });
  }
  return { descriptionMarkdown, storySections, links };
}

/** Preserve text and array order exactly; validation never trims or fills missing fields. */
export function parseProjectCampaignContentSnapshot(value: unknown): ProjectCampaignContentSnapshot { return snapshot(value, false); }
/** A complete prior snapshot can exceed new-authoring limits so older content can be cleared. */
export function parseExpectedProjectCampaignContentSnapshot(value: unknown): ProjectCampaignContentSnapshot { return snapshot(value, true); }
export function parseUpdateProjectCampaignContentInput(value: unknown): UpdateProjectCampaignContentInput {
  const row = object(value, ['expected', 'content'], 'Campaign update');
  return { expected: parseExpectedProjectCampaignContentSnapshot(row.expected), content: parseProjectCampaignContentSnapshot(row.content) };
}
