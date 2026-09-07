import { SLUG_MAX, SLUG_PATTERN, slugify } from './project-create-form';

export { SLUG_MAX };
export const ORGANIZATION_NAME_MAX = 80;

export type OrganizationField = 'name' | 'slug';
export type OrganizationFormValues = { name: string; slug: string };
export type OrganizationFieldError = { field: OrganizationField; message: string };
export type OrganizationRejection = 'conflict' | 'forbidden' | 'invalid' | 'transport';

export type OrganizationFormState =
  | { status: 'idle' }
  | { status: 'invalid'; errors: OrganizationFieldError[]; values: OrganizationFormValues }
  | { status: 'rejected'; reason: OrganizationRejection; message: string; values: OrganizationFormValues; existingOrganization?: { slug: string; name: string } };

export type OrganizationValidation =
  | { ok: true; input: OrganizationFormValues }
  | { ok: false; errors: OrganizationFieldError[] };

export function organizationFieldId(field: OrganizationField): string {
  return `organization-${field}`;
}

export function emptyOrganizationFormValues(): OrganizationFormValues {
  return { name: '', slug: '' };
}

function text(formData: FormData, name: OrganizationField): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** Raw submitted strings are kept so ordinary failures never erase or rewrite an entry. */
export function readOrganizationFormValues(formData: FormData): OrganizationFormValues {
  return { name: text(formData, 'name'), slug: text(formData, 'slug') };
}

export function organizationSlug(name: string): string {
  return slugify(name);
}

export function deriveOrganizationSlug(name: string, currentSlug: string, slugEdited: boolean): string {
  if (slugEdited && currentSlug.trim().length > 0) return currentSlug;
  return organizationSlug(name);
}

export function isOrganizationSlugCustom(values: OrganizationFormValues): boolean {
  const slug = values.slug.trim();
  return slug.length > 0 && slug !== organizationSlug(values.name);
}

export function validateOrganizationForm(values: OrganizationFormValues): OrganizationValidation {
  const errors: OrganizationFieldError[] = [];
  const name = values.name.trim();
  const slug = values.slug.trim();

  if (!name) errors.push({ field: 'name', message: 'Give the organization a name.' });
  else if (name.length > ORGANIZATION_NAME_MAX) {
    errors.push({ field: 'name', message: `Keep the name to ${ORGANIZATION_NAME_MAX} characters.` });
  }

  if (!slug) errors.push({ field: 'slug', message: 'Choose an address for the organization.' });
  else if (slug.length > SLUG_MAX) {
    errors.push({ field: 'slug', message: `Keep the address to ${SLUG_MAX} characters.` });
  } else if (!SLUG_PATTERN.test(slug)) {
    errors.push({ field: 'slug', message: 'Use lowercase letters, numbers and single dashes.' });
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, input: { name, slug } };
}

export function organizationRejectionMessage(
  code: string,
  message: string,
): { reason: Exclude<OrganizationRejection, 'transport'>; message: string } {
  if (code === 'CONFLICT') {
    return { reason: 'conflict', message: 'That organization address is already taken. Choose another one.' };
  }
  if (code === 'FORBIDDEN') {
    return { reason: 'forbidden', message: message || 'You are not allowed to create this organization.' };
  }
  return { reason: 'invalid', message: message || 'The server did not accept the organization.' };
}
