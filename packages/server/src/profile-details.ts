import { isDeepStrictEqual } from 'node:util';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { ProfileLink, ProfileSkill, UserProfileDetails } from './models.js';
import type { PublicProfileView } from './query-types.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

export interface ProfileDetailsPatch {
  displayName?: string;
  bio?: string;
  skills?: ProfileSkill[];
  links?: ProfileLink[];
}
export const PROFILE_DETAILS_LIMITS = {
  displayName: 100,
  bio: 4000,
  skills: 30,
  links: 20,
  id: 80,
  skillName: 80,
  linkLabel: 120,
  url: 2048,
} as const;
function invalid(message: string): never {
  throw new DomainError('INVALID_INPUT', message);
}
function object(value: unknown, allowed: string[], field: string): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    invalid(`Invalid ${field} fields`);
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number, field: string, empty = false): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!empty && !value.trim()) ||
    value.includes('\0') ||
    [...value].some((character) => {
      const code = character.codePointAt(0)!;
      return code >= 0xd800 && code <= 0xdfff;
    })
  )
    invalid(`Invalid ${field}`);
  return value;
}
function id(value: unknown): string {
  const result = text(value, PROFILE_DETAILS_LIMITS.id, 'profile item ID');
  if (!/^[A-Za-z0-9_-]+$/.test(result)) invalid('Invalid profile item ID');
  return result;
}
function collection<T extends { id: string }>(
  value: unknown,
  max: number,
  field: string,
  parse: (row: unknown) => T,
): T[] {
  if (!Array.isArray(value) || value.length > max) invalid(`Invalid ${field}`);
  // Array.from visits holes as undefined so a sparse direct AppContract input cannot
  // succeed in memory and become invalid [null] after JSON persistence.
  const result = Array.from(value, parse);
  if (new Set(result.map((row) => row.id)).size !== result.length)
    invalid(`Duplicate ${field} IDs`);
  return result;
}
/** Public author metadata only. IDs are caller-chosen, stable within each profile collection. */
export function parseProfileDetailsPatch(value: unknown): ProfileDetailsPatch {
  const input = object(value, ['displayName', 'bio', 'skills', 'links'], 'profile');
  const result: ProfileDetailsPatch = {};
  if (Object.hasOwn(input, 'displayName'))
    result.displayName = text(
      input.displayName,
      PROFILE_DETAILS_LIMITS.displayName,
      'display name',
    );
  if (Object.hasOwn(input, 'bio'))
    result.bio = text(input.bio, PROFILE_DETAILS_LIMITS.bio, 'bio', true);
  if (Object.hasOwn(input, 'skills'))
    result.skills = collection(input.skills, PROFILE_DETAILS_LIMITS.skills, 'skills', (value) => {
      const row = object(value, ['id', 'name'], 'skill');
      return {
        id: id(row.id),
        name: text(row.name, PROFILE_DETAILS_LIMITS.skillName, 'skill name'),
      };
    });
  if (Object.hasOwn(input, 'links'))
    result.links = collection(input.links, PROFILE_DETAILS_LIMITS.links, 'links', (value) => {
      const row = object(value, ['id', 'label', 'url'], 'link');
      const url = text(row.url, PROFILE_DETAILS_LIMITS.url, 'link URL');
      if (
        [...url].some(
          (character) => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127,
        )
      )
        invalid('Invalid link URL');
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return invalid('Invalid link URL');
      }
      if (
        !['https:', 'http:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.href.length > PROFILE_DETAILS_LIMITS.url
      )
        invalid('Link URL must be HTTP(S) without credentials');
      return {
        id: id(row.id),
        label: text(row.label, PROFILE_DETAILS_LIMITS.linkLabel, 'link label'),
        url: parsed.href,
      };
    });
  return result;
}

/** Expected values cover exactly the fields being patched, never unrelated profile fields. */
export function parseExpectedProfileFields(
  patch: ProfileDetailsPatch,
  value: unknown,
): ProfileDetailsPatch | undefined {
  if (value === undefined) return undefined;
  const input = object(value, ['displayName', 'bio', 'skills', 'links'], 'expected profile');
  const collections: Record<string, unknown> = {};
  if (Object.hasOwn(input, 'skills')) collections.skills = input.skills;
  if (Object.hasOwn(input, 'links')) collections.links = input.links;
  const expected = parseProfileDetailsPatch(collections);
  // These are comparison-only legacy values. They are never written; new write limits
  // must not prevent repairing an old empty name or overlong authored text.
  for (const key of ['displayName', 'bio'] as const) {
    if (!Object.hasOwn(input, key)) continue;
    if (typeof input[key] !== 'string') invalid(`Invalid expected ${key}`);
    expected[key] = input[key];
  }
  if (!isDeepStrictEqual(Object.keys(patch).sort(), Object.keys(expected).sort()))
    invalid('Expected profile fields must match the submitted fields');
  return expected;
}

export function requireExpectedProfileFields(
  current: ProfileDetailsPatch,
  expected: ProfileDetailsPatch | undefined,
): void {
  if (expected === undefined) return;
  const selected = Object.fromEntries(
    Object.keys(expected).map((key) => [key, current[key as keyof ProfileDetailsPatch]]),
  );
  if (!isDeepStrictEqual(parseExpectedProfileFields(expected, selected), expected)) {
    throw new DomainError(
      'CONFLICT',
      'Your profile changed. Reload the saved profile before retrying these fields.',
    );
  }
}

export async function updateProfile(
  app: MultiplayerApp,
  actorId: string,
  input: ProfileDetailsPatch,
  expectedFields?: ProfileDetailsPatch,
): Promise<PublicProfileView> {
  const patch = parseProfileDetailsPatch(input);
  const expected = parseExpectedProfileFields(patch, expectedFields);
  return withTaskPublicationWrite(app, async () => {
    const initialUser = app.db.users.find((row) => row.id === actorId);
    if (!initialUser) throw new DomainError('UNAUTHORIZED', 'Sign in to edit your profile');
    const previous = await app.getPublicProfile(initialUser.username);
    // Ordinary identity writes do not share this queue. Refresh after the awaited read
    // so a completed username claim/save cannot be replaced by a stale full-user copy.
    const user = app.db.users.find((row) => row.id === actorId);
    if (!user) throw new DomainError('UNAUTHORIZED', 'Sign in to edit your profile');
    const current = app.db.profileDetails.find((row) => row.userId === actorId);
    requireExpectedProfileFields(
      {
        displayName: user.displayName,
        bio: user.bio,
        skills: current?.skills ?? [],
        links: current?.links ?? [],
      },
      expected,
    );
    const details: UserProfileDetails = {
      userId: actorId,
      skills: patch.skills ?? current?.skills ?? [],
      links: patch.links ?? current?.links ?? [],
    };
    const nextUser = {
      ...user,
      displayName: patch.displayName ?? user.displayName,
      bio: patch.bio ?? user.bio,
    };
    // Commit only after durable persistence; all user fields below come from the fresh row.
    const result = {
      ...previous,
      username: user.username,
      displayName: nextUser.displayName,
      bio: nextUser.bio,
      skills: details.skills,
      links: details.links,
    };
    if (Object.keys(patch).length) {
      const staged = {
        ...app.db,
        users: app.db.users.map((row) => (row.id === actorId ? nextUser : row)),
        profileDetails: [...app.db.profileDetails.filter((row) => row.userId !== actorId), details],
      };
      await taskPublicationPersistence(app)(staged, () => {
        user.displayName = nextUser.displayName;
        user.bio = nextUser.bio;
        app.db.profileDetails = staged.profileDetails;
      });
    }
    return structuredClone(result);
  });
}
