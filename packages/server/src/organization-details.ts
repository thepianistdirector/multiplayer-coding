import { DomainError } from '@multiplayer/domain';
import { isDeepStrictEqual } from 'node:util';
import type { MultiplayerApp } from './app.js';
import type { Organization } from './models.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

export interface OrganizationDetailsPatch {
  name?: string;
  description?: string;
  websiteUrl?: string | null;
}
export const ORGANIZATION_DETAILS_LIMITS = {
  name: 100,
  description: 4000,
  websiteUrl: 2048,
} as const;
const keys = ['name', 'description', 'websiteUrl'] as const;
function invalid(message: string): never {
  throw new DomainError('INVALID_INPUT', message);
}
function object(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !(keys as readonly string[]).includes(key))
  )
    invalid('Invalid organization metadata fields');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number, empty: boolean): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!empty && !value.trim()) ||
    value.includes('\0') ||
    [...value].some((c) => {
      const n = c.codePointAt(0)!;
      return n >= 0xd800 && n <= 0xdfff;
    })
  )
    invalid('Invalid organization metadata text');
  return value;
}
function website(value: unknown): string | null {
  if (value === null) return null;
  const raw = text(value, ORGANIZATION_DETAILS_LIMITS.websiteUrl, false);
  if (
    [...raw].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)
  )
    invalid('Invalid organization website URL');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return invalid('Invalid organization website URL');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href.length > ORGANIZATION_DETAILS_LIMITS.websiteUrl
  )
    invalid('Organization website must be HTTP(S) without credentials');
  return url.href;
}
export function parseOrganizationDetailsPatch(value: unknown): OrganizationDetailsPatch {
  const input = object(value),
    result: OrganizationDetailsPatch = {};
  if (Object.hasOwn(input, 'name'))
    result.name = text(input.name, ORGANIZATION_DETAILS_LIMITS.name, false);
  if (Object.hasOwn(input, 'description'))
    result.description = text(input.description, ORGANIZATION_DETAILS_LIMITS.description, true);
  if (Object.hasOwn(input, 'websiteUrl')) result.websiteUrl = website(input.websiteUrl);
  return result;
}
/** Expected text is comparison-only and may contain a legacy empty/overlong name. */
export function parseExpectedOrganizationFields(
  patch: OrganizationDetailsPatch,
  value: unknown,
): OrganizationDetailsPatch | undefined {
  if (value === undefined) return undefined;
  const input = object(value),
    result: OrganizationDetailsPatch = {};
  for (const key of ['name', 'description'] as const)
    if (Object.hasOwn(input, key)) {
      if (typeof input[key] !== 'string') invalid('Invalid expected organization text');
      result[key] = input[key];
    }
  if (Object.hasOwn(input, 'websiteUrl')) result.websiteUrl = website(input.websiteUrl);
  if (!isDeepStrictEqual(Object.keys(patch).sort(), Object.keys(result).sort()))
    invalid('Expected organization fields must match the submitted fields');
  return result;
}
export function requireExpectedOrganizationFields(
  current: Organization,
  expected: OrganizationDetailsPatch | undefined,
): void {
  if (expected === undefined) return;
  const selected = Object.fromEntries(
    Object.keys(expected).map((key) => [key, current[key as keyof OrganizationDetailsPatch]]),
  );
  if (!isDeepStrictEqual(parseExpectedOrganizationFields(expected, selected), expected))
    throw new DomainError(
      'CONFLICT',
      'Organization details changed. Reload before retrying these fields.',
    );
}
/** Defaults old file records without modifying their stored identity or authored name. */
export function organizationDetails(org: Organization): Organization {
  return { ...org, description: org.description ?? '', websiteUrl: org.websiteUrl ?? null };
}
export async function updateOrganizationDetails(
  app: MultiplayerApp,
  actorId: string,
  slug: string,
  input: OrganizationDetailsPatch,
  expectedInput?: OrganizationDetailsPatch,
): Promise<Organization> {
  const patch = parseOrganizationDetailsPatch(input),
    expected = parseExpectedOrganizationFields(patch, expectedInput);
  return withTaskPublicationWrite(app, async () => {
    if (!app.db.users.some((user) => user.id === actorId))
      throw new DomainError('UNAUTHORIZED', 'Sign in to edit organization details');
    // Use the ordinary read boundary, then reread after its await before staging any data.
    await app.getOrganization(slug, actorId);
    const org = app.db.organizations.find((row) => row.slug === slug);
    if (!org) throw new DomainError('NOT_FOUND', 'Organization not found');
    if (
      !app.db.organizationMembers.some(
        (member) =>
          member.organizationId === org.id &&
          member.userId === actorId &&
          member.role === 'ORG_OWNER',
      )
    )
      throw new DomainError('FORBIDDEN', 'Only the organization owner can edit these details');
    const current = organizationDetails(org);
    requireExpectedOrganizationFields(current, expected);
    const next = { ...current, ...patch };
    if (Object.keys(patch).length)
      await taskPublicationPersistence(app)(
        {
          ...app.db,
          organizations: app.db.organizations.map((row) => (row.id === org.id ? next : row)),
        },
        () => {
          org.name = next.name;
          org.description = next.description;
          org.websiteUrl = next.websiteUrl;
        },
      );
    return structuredClone(next);
  });
}
