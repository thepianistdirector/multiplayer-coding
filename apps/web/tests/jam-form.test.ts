import { describe, expect, test } from 'vitest';
import {
  JAM_DESCRIPTION_MAX,
  deriveJamSlug,
  formatJamMoment,
  getJamTiming,
  isJamSlugCustom,
  normalizeJamDemoHref,
  readJamFormValues,
  readJamProjectId,
  slugifyJam,
  validateJamForm,
} from '../lib/jam-form';

describe('build jam form', () => {
  test('derives a routable address until the address is edited', () => {
    expect(slugifyJam('Café Games & Tools')).toBe('cafe-games-tools');
    expect(deriveJamSlug('Spring Build', '', false)).toBe('spring-build');
    expect(deriveJamSlug('Different name', 'kept-address', true)).toBe('kept-address');
    expect(isJamSlugCustom({ name: 'Spring Build', slug: 'spring-build' })).toBe(false);
    expect(isJamSlugCustom({ name: 'Spring Build', slug: 'custom' })).toBe(true);
  });

  test('keeps raw form values for recovery and trims the accepted input', () => {
    const data = new FormData();
    data.set('name', '  Spring Build  ');
    data.set('slug', 'spring-build');
    data.set('description', '  Build local-first tools.  ');
    data.set('projectId', 'prj_one');

    const values = readJamFormValues(data);
    expect(values.name).toBe('  Spring Build  ');
    expect(readJamProjectId(data)).toBe('prj_one');
    expect(validateJamForm(values)).toEqual({
      ok: true,
      input: { name: 'Spring Build', slug: 'spring-build', description: 'Build local-first tools.' },
    });
  });

  test('returns focused errors for blank, malformed and long values', () => {
    const result = validateJamForm({
      name: '',
      slug: 'Not valid',
      description: 'x'.repeat(JAM_DESCRIPTION_MAX + 1),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((error) => error.field)).toEqual(['name', 'slug', 'description']);
  });
});

describe('build jam timing', () => {
  test('derives status only from the saved start and end instants', () => {
    expect(getJamTiming(100, 200, 99).phase).toBe('upcoming');
    expect(getJamTiming(100, 200, 100).phase).toBe('open');
    expect(getJamTiming(100, 200, 200).phase).toBe('open');
    expect(getJamTiming(100, 200, 201).phase).toBe('ended');
  });

  test('formats the saved instant explicitly in UTC', () => {
    expect(formatJamMoment(Date.UTC(2026, 8, 4, 18, 30))).toContain('Sep 4, 2026');
    expect(formatJamMoment(Date.UTC(2026, 8, 4, 18, 30))).toContain('18:30');
  });

  test('turns only saved HTTP and HTTPS demo addresses into links', () => {
    expect(normalizeJamDemoHref('https://demo.example/build')).toBe('https://demo.example/build');
    expect(normalizeJamDemoHref('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000/');
    expect(normalizeJamDemoHref('javascript:alert(1)')).toBeNull();
    expect(normalizeJamDemoHref('not a URL')).toBeNull();
  });
});
