import { expect, test } from 'vitest';
import {
  ORGANIZATION_NAME_MAX,
  SLUG_MAX,
  deriveOrganizationSlug,
  isOrganizationSlugCustom,
  organizationRejectionMessage,
  organizationSlug,
  readOrganizationFormValues,
  validateOrganizationForm,
} from '../lib/organization-form';

test('organization addresses stay routable and bounded', () => {
  expect(organizationSlug('Tandúna Research Lab')).toBe('tanduna-research-lab');
  expect(organizationSlug('---')).toBe('');
  expect(organizationSlug('x'.repeat(SLUG_MAX + 10)).length).toBe(SLUG_MAX);
});

test('the address follows the name until it is deliberately edited', () => {
  expect(deriveOrganizationSlug('New Group', 'old-group', false)).toBe('new-group');
  expect(deriveOrganizationSlug('New Group', 'community-lab', true)).toBe('community-lab');
  expect(deriveOrganizationSlug('New Group', '', true)).toBe('new-group');
  expect(isOrganizationSlugCustom({ name: 'New Group', slug: 'new-group' })).toBe(false);
  expect(isOrganizationSlugCustom({ name: 'New Group', slug: 'community-lab' })).toBe(true);
});

test('submitted values survive unchanged while accepted input is trimmed', () => {
  const form = new FormData();
  form.set('name', '  Community Tools  ');
  form.set('slug', 'community-tools');
  const values = readOrganizationFormValues(form);
  expect(values).toEqual({ name: '  Community Tools  ', slug: 'community-tools' });
  expect(validateOrganizationForm(values)).toEqual({
    ok: true,
    input: { name: 'Community Tools', slug: 'community-tools' },
  });
});

test('validation names every ordinary field error', () => {
  const result = validateOrganizationForm({
    name: 'x'.repeat(ORGANIZATION_NAME_MAX + 1),
    slug: 'Bad Address',
  });
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.errors.map((error) => error.field)).toEqual(['name', 'slug']);

  const blank = validateOrganizationForm({ name: '', slug: '' });
  expect(blank.ok).toBe(false);
  if (blank.ok) return;
  expect(blank.errors.map((error) => error.field)).toEqual(['name', 'slug']);
});

test('server rejection codes become recoverable form feedback', () => {
  expect(organizationRejectionMessage('CONFLICT', 'Organization slug taken')).toEqual({
    reason: 'conflict',
    message: 'That organization address is already taken. Choose another one.',
  });
  expect(organizationRejectionMessage('FORBIDDEN', 'Organization creation denied')).toEqual({
    reason: 'forbidden',
    message: 'Organization creation denied',
  });
});
