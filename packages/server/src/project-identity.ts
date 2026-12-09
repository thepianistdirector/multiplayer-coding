import { DomainError } from '@multiplayer/domain';

/** A project's public name and tagline, compared and saved exactly (#158). */
export interface ProjectIdentitySnapshot {
  name: string;
  tagline: string;
}
export interface UpdateProjectIdentityInput {
  expected: ProjectIdentitySnapshot;
  content: ProjectIdentitySnapshot;
}

/** Limits in Unicode code points, the unit PostgreSQL's char_length counts. */
export const PROJECT_NAME_MAX = 200;
export const PROJECT_TAGLINE_MAX = 500;

const KEYS = ['name', 'tagline'] as const;
// NUL or a UTF-16 surrogate that is not part of a pair: text PostgreSQL can never store.
export const UNSTORABLE = new RegExp('\\0|[\\ud800-\\udbff](?![\\udc00-\\udfff])|(?<![\\ud800-\\udbff])[\\udc00-\\udfff]');
// A line break of any kind: a name or tagline is one line.
export const LINE_BREAK = new RegExp('[\\r\\n\\u0085\\u2028\\u2029]');
// "Blank" is the same set in SQL (0073): ASCII space and tab, the Unicode space separators (Zs) and the
// invisible format characters (soft hyphen, zero-width spaces and joiners, word joiner, BOM).
export const VISIBLE = new RegExp('[^ \\t\\u00a0\\u00ad\\u1680\\u180e\\u2000-\\u200f\\u202f\\u205f-\\u2064\\u3000\\ufeff]');
// C0 and C1 control characters (NUL is already unstorable). 0074 and 0075 refuse the same range.
// eslint-disable-next-line no-control-regex -- matching control characters is the point of this rule
export const CONTROL = new RegExp('[\\u0001-\\u001f\\u007f-\\u009f]');

function snapshot(value: unknown, label: string): ProjectIdentitySnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DomainError('INVALID_INPUT', `${label} must be an object with name and tagline`);
  const keys = Object.keys(value);
  if (keys.length !== KEYS.length || !KEYS.every((key) => typeof (value as Record<string, unknown>)[key] === 'string'))
    throw new DomainError('INVALID_INPUT', `${label} must be an object with name and tagline`);
  const { name, tagline } = value as ProjectIdentitySnapshot;
  // Unstorable text can never match a saved value; both stores refuse it the same way.
  if (UNSTORABLE.test(name) || UNSTORABLE.test(tagline))
    throw new DomainError('INVALID_INPUT', `${label} holds text that cannot be stored`);
  return { name, tagline };
}

function checkText(text: string, field: string, max: number): void {
  if (LINE_BREAK.test(text)) throw new DomainError('INVALID_INPUT', `The ${field} must be one line of text.`);
  if (CONTROL.test(text)) throw new DomainError('INVALID_INPUT', `The ${field} cannot contain control characters.`);
  if (!VISIBLE.test(text)) throw new DomainError('INVALID_INPUT', `The ${field} cannot be empty.`);
  if ([...text].length > max) throw new DomainError('INVALID_INPUT', `Keep the ${field} to ${max} characters.`);
}

/**
 * Parse an identity edit. `expected` is checked for shape only and compared exactly, so a saved legacy value
 * that would fail today's rules still matches; `content` must be a valid replacement.
 */
export function parseUpdateProjectIdentityInput(input: unknown): UpdateProjectIdentityInput {
  if (!input || typeof input !== 'object') throw new DomainError('INVALID_INPUT', 'Provide expected and content');
  const raw = input as Record<string, unknown>;
  const expected = snapshot(raw.expected, 'expected');
  const content = snapshot(raw.content, 'content');
  checkText(content.name, 'name', PROJECT_NAME_MAX);
  checkText(content.tagline, 'tagline', PROJECT_TAGLINE_MAX);
  return { expected, content };
}

/** The roles that may edit a project's name and tagline: no platform-admin path. */
export function identityEditorRole(projectRole: string | null | undefined, orgRole: string | null | undefined): boolean {
  return projectRole === 'OWNER' || projectRole === 'ADMIN' || orgRole === 'ORG_OWNER' || orgRole === 'ORG_ADMIN';
}
