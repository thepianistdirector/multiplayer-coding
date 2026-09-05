export const JAM_NAME_MAX = 80;
export const JAM_SLUG_MAX = 48;
export const JAM_DESCRIPTION_MAX = 1200;
export const JAM_DURATION_MS = 14 * 86_400_000;

export const JAM_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type JamField = 'name' | 'slug' | 'description';

export interface JamFormValues {
  name: string;
  slug: string;
  description: string;
}

export interface JamFieldError {
  field: JamField;
  message: string;
}

export type JamFormState =
  | { status: 'idle' }
  | { status: 'invalid'; errors: JamFieldError[]; values: JamFormValues }
  | { status: 'rejected'; reason: 'conflict' | 'forbidden' | 'invalid' | 'transport'; message: string; values: JamFormValues };

export type JamRegistrationState =
  | { status: 'idle' }
  | { status: 'invalid'; message: string; projectId: string }
  | { status: 'rejected'; message: string; projectId: string }
  | { status: 'saved'; projectId: string; projectName: string; projectSlug: string };

export interface CreateJamInput {
  name: string;
  slug: string;
  description: string;
}

export type JamValidation =
  | { ok: true; input: CreateJamInput }
  | { ok: false; errors: JamFieldError[] };

export interface JamTiming {
  phase: 'upcoming' | 'open' | 'ended';
  label: string;
  tone: 'info' | 'success' | 'muted';
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export function emptyJamFormValues(): JamFormValues {
  return { name: '', slug: '', description: '' };
}

export function readJamFormValues(formData: FormData): JamFormValues {
  return {
    name: text(formData, 'name'),
    slug: text(formData, 'slug'),
    description: text(formData, 'description'),
  };
}

export function readJamProjectId(formData: FormData): string {
  return text(formData, 'projectId');
}

export function jamFieldId(field: JamField): string {
  return `jam-${field}`;
}

export function slugifyJam(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, JAM_SLUG_MAX)
    .replace(/-+$/g, '');
}

export function deriveJamSlug(name: string, currentSlug: string, slugEdited: boolean): string {
  if (slugEdited && currentSlug.trim().length > 0) return currentSlug;
  return slugifyJam(name);
}

export function isJamSlugCustom(values: Pick<JamFormValues, 'name' | 'slug'>): boolean {
  const slug = values.slug.trim();
  return slug.length > 0 && slug !== slugifyJam(values.name);
}

export function validateJamForm(values: JamFormValues): JamValidation {
  const errors: JamFieldError[] = [];
  const name = values.name.trim();
  const slug = values.slug.trim();
  const description = values.description.trim();

  if (!name) errors.push({ field: 'name', message: 'Give the build jam a name.' });
  else if (name.length > JAM_NAME_MAX) {
    errors.push({ field: 'name', message: `Keep the name to ${JAM_NAME_MAX} characters.` });
  }

  if (!slug) errors.push({ field: 'slug', message: 'Choose an address for the build jam.' });
  else if (slug.length > JAM_SLUG_MAX) {
    errors.push({ field: 'slug', message: `Keep the address to ${JAM_SLUG_MAX} characters.` });
  } else if (!JAM_SLUG_PATTERN.test(slug)) {
    errors.push({ field: 'slug', message: 'Use lowercase letters, numbers and single dashes, for example spring-build.' });
  }

  if (!description) errors.push({ field: 'description', message: 'Describe what teams will build.' });
  else if (description.length > JAM_DESCRIPTION_MAX) {
    errors.push({ field: 'description', message: `Keep the description to ${JAM_DESCRIPTION_MAX} characters.` });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, input: { name, slug, description } };
}

export function jamRejectionMessage(code: string, message: string): { reason: 'conflict' | 'forbidden' | 'invalid'; message: string } {
  if (code === 'CONFLICT') {
    return { reason: 'conflict', message: 'That address is already in use. Choose a different slug.' };
  }
  if (code === 'FORBIDDEN') {
    return { reason: 'forbidden', message: 'Your account cannot create build jams.' };
  }
  return { reason: 'invalid', message: message || 'The server did not accept the build jam.' };
}

export function getJamTiming(startsAt: number, endsAt: number, at: number): JamTiming {
  if (at < startsAt) return { phase: 'upcoming', label: 'Upcoming', tone: 'info' };
  if (at <= endsAt) return { phase: 'open', label: 'Open now', tone: 'success' };
  return { phase: 'ended', label: 'Ended', tone: 'muted' };
}

const JAM_MOMENT = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
  hour12: false,
});

export function formatJamMoment(value: number): string {
  return JAM_MOMENT.format(new Date(value));
}

export function normalizeJamDemoHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
