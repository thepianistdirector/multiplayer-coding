import { describe, expect, it } from 'vitest';
import { parseExpectedProfileFields, parseProfileDetailsPatch } from '../src/profile-details.js';

// Saving, ordering and conflicts are covered on the database in pg/profile-details.pg.test.ts.
const details = {
  displayName: 'Ada Lovelace',
  bio: 'First line\r\n\n  Second line  ',
  skills: [
    { id: 'sk_math', name: 'Mathematics' },
    { id: 'sk_art', name: '  Art  ' },
  ],
  links: [
    { id: 'ln_work', label: '  Work  ', url: 'HTTPS://EXAMPLE.TEST/work' },
    { id: 'ln_notes', label: 'Notes', url: 'http://example.test/notes' },
  ],
};
const invalid = expect.objectContaining({ code: 'INVALID_INPUT' });

describe('profile details input', () => {
  it('preserves author text while normalizing only navigable URLs', () => {
    expect(parseProfileDetailsPatch(details)).toEqual({
      ...details,
      links: [{ ...details.links[0], url: 'https://example.test/work' }, details.links[1]],
    });
  });

  it.each([
    ['no object', undefined],
    ['an array', []],
    ['an unknown field', { unknown: true }],
    ['an identity field', { userId: 'other', bio: 'Changed' }],
    ['an email', { email: 'changed@local.test' }],
    ['an admin flag', { isPlatformAdmin: true }],
    ['a blank name', { displayName: ' ' }],
    ['a null bio', { bio: null }],
    ['a NUL byte', { bio: '\0' }],
    ['a lone surrogate', { bio: '\ud800' }],
    ['null skills', { skills: null }],
    ['too many skills', { skills: Array.from({ length: 31 }, (_, i) => ({ id: `s${i}`, name: 'S' })) }],
    ['duplicate skill IDs', { skills: [{ id: 'same', name: 'One' }, { id: 'same', name: 'Two' }] }],
    ['an empty link label', { links: [{ id: 'ok', label: '', url: 'https://example.test' }] }],
    ['a spaced ID', { links: [{ id: 'space id', label: 'X', url: 'https://example.test' }] }],
    ['a script URL', { links: [{ id: 'bad', label: 'Bad', url: 'javascript:alert(1)' }] }],
    ['URL credentials', { links: [{ id: 'a', label: 'A', url: 'https://user:pass@example.test' }] }],
  ])('rejects %s', (_label, value) => {
    expect(() => parseProfileDetailsPatch(value)).toThrow(invalid);
  });

  it('rejects sparse skills and links', () => {
    const sparseSkills = [{ id: 'valid', name: 'Valid' }];
    sparseSkills.length = 2;
    const sparseLinks = [{ id: 'valid', label: 'Valid', url: 'https://example.test' }];
    sparseLinks.length = 2;
    for (const patch of [{ skills: new Array(1) }, { links: new Array(1) }, { skills: sparseSkills }, { links: sparseLinks }]) {
      expect(() => parseProfileDetailsPatch(patch)).toThrow(invalid);
    }
  });

  it('requires expected values for exactly the fields being saved', () => {
    for (const expected of [{}, { bio: '', displayName: 'Ada' }, { bio: '', userId: 'owner' }, null]) {
      expect(() => parseExpectedProfileFields({ bio: 'New' }, expected)).toThrow(invalid);
    }
    expect(() => parseExpectedProfileFields({ skills: [] }, { skills: new Array(1) })).toThrow(invalid);
    expect(parseExpectedProfileFields({ bio: 'New' }, undefined)).toBeUndefined();
  });
});
