import { DomainError } from '@multiplayer/domain';
import { LINE_BREAK, UNSTORABLE, VISIBLE } from './project-identity.js';

/** Change an existing project's free-text category (#162), against the exact saved value. */
export interface UpdateProjectCategoryInput {
  expected: string;
  content: string;
}

/** This setter's limit, in Unicode code points (PostgreSQL's char_length). */
export const PROJECT_CATEGORY_MAX = 100;
// C0 and C1 control characters (NUL is already unstorable); 0074 refuses the same range.
// eslint-disable-next-line no-control-regex -- matching control characters is the point of this rule
const CONTROL = new RegExp('[\\u0001-\\u001f\\u007f-\\u009f]');

/**
 * `expected` is any storable saved value, compared exactly (legacy values may be empty or long);
 * `content` follows the name and tagline rules: one line, a visible character, at most 100 code points.
 */
export function parseUpdateProjectCategoryInput(input: unknown): UpdateProjectCategoryInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('INVALID_INPUT', 'Provide expected and content');
  const raw = input as Record<string, unknown>;
  const keys = Object.keys(raw);
  if (keys.length !== 2 || typeof raw.expected !== 'string' || typeof raw.content !== 'string')
    throw new DomainError('INVALID_INPUT', 'Provide expected and content as text');
  const { expected, content } = raw as unknown as UpdateProjectCategoryInput;
  if (UNSTORABLE.test(expected) || UNSTORABLE.test(content)) throw new DomainError('INVALID_INPUT', 'The category holds text that cannot be stored');
  if (LINE_BREAK.test(content)) throw new DomainError('INVALID_INPUT', 'The category must be one line of text.');
  if (CONTROL.test(content)) throw new DomainError('INVALID_INPUT', 'The category cannot contain control characters.');
  if (!VISIBLE.test(content)) throw new DomainError('INVALID_INPUT', 'The category cannot be empty.');
  if ([...content].length > PROJECT_CATEGORY_MAX) throw new DomainError('INVALID_INPUT', `Keep the category to ${PROJECT_CATEGORY_MAX} characters.`);
  return { expected, content };
}
