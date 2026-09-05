/**
 * Conversion and validation for the new-project form.
 *
 * Pure and dependency-free at runtime so the client form and the server action
 * share one vocabulary of field names, values and messages. The server accepts
 * `createProject` input without format rules of its own (it rejects a taken slug
 * with CONFLICT and an owned-project limit with QUOTA_EXCEEDED); the length and
 * slug rules here are interface rules that keep addresses routable and listings
 * readable. The server stays authoritative for conflicts and quotas, which are
 * shown as recoverable errors with the input kept.
 *
 * The server's QUOTA_EXCEEDED is a limit on active owned projects. It is not the
 * upcoming creator plan, which will count active published campaigns; no
 * publication state, plan lookup or checkout exists in this interface yet.
 */
import type { ProjectKind, ProjectVisibility } from '@multiplayer/domain';

export const VISIBILITIES: readonly ProjectVisibility[] = ['PUBLIC', 'UNLISTED', 'PRIVATE'];
export const KINDS: readonly ProjectKind[] = ['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'];

export const NAME_MAX = 80;
export const SLUG_MAX = 48;
export const TAGLINE_MAX = 160;
export const CATEGORY_MAX = 40;
export const LICENSE_MAX = 40;

/** Lowercase letters and digits, single dashes between groups. Routable in `/p/[slug]`. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ProjectField = 'name' | 'slug' | 'tagline' | 'description' | 'visibility' | 'kind' | 'category' | 'license';

export interface ProjectFormValues {
  name: string;
  slug: string;
  tagline: string;
  description: string;
  visibility: string;
  kind: string;
  category: string;
  license: string;
}

export interface ProjectFieldError {
  field: ProjectField;
  message: string;
}

/** `transport`: the request never got an answer, so whether the project was created is unknown. */
export type ProjectRejection = 'conflict' | 'quota' | 'forbidden' | 'invalid' | 'transport';

/** State returned by the create action to `useActionState`. Serializable on purpose. */
export type ProjectFormState =
  | { status: 'idle' }
  | { status: 'invalid'; errors: ProjectFieldError[]; values: ProjectFormValues }
  | { status: 'rejected'; reason: ProjectRejection; message: string; values: ProjectFormValues };

/** Exactly the fields `createProject` accepts, with optional keys present only when set. */
export interface CreateProjectInput {
  name: string;
  slug: string;
  tagline: string;
  descriptionMarkdown: string;
  visibility: ProjectVisibility;
  kind: ProjectKind;
  category?: string;
  licenseSpdx?: string;
}

export type ProjectValidation =
  | { ok: true; input: CreateProjectInput }
  | { ok: false; errors: ProjectFieldError[] };

export function fieldId(field: ProjectField): string {
  return `project-${field}`;
}

export function emptyProjectFormValues(): ProjectFormValues {
  return {
    name: '',
    slug: '',
    tagline: '',
    description: '',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
    category: '',
    license: '',
  };
}

/** Address derived from a name: lowercase ASCII, single dashes, never starting or ending with one. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

/**
 * The slug follows the name until the person edits it. A deliberately edited
 * slug is never overwritten by a later name change; clearing the slug hands it
 * back to derivation.
 */
export function deriveSlug(name: string, currentSlug: string, slugEdited: boolean): string {
  if (slugEdited && currentSlug.trim().length > 0) return currentSlug;
  return slugify(name);
}

/** True when the stored slug is not simply the derivation of the stored name. */
export function isSlugCustom(values: Pick<ProjectFormValues, 'name' | 'slug'>): boolean {
  const slug = values.slug.trim();
  return slug.length > 0 && slug !== slugify(values.name);
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** Raw strings exactly as typed, so a failed submission can be shown back unchanged. */
export function readProjectFormValues(formData: FormData): ProjectFormValues {
  return {
    name: text(formData, 'name'),
    slug: text(formData, 'slug'),
    tagline: text(formData, 'tagline'),
    description: text(formData, 'description'),
    visibility: text(formData, 'visibility'),
    kind: text(formData, 'kind'),
    category: text(formData, 'category'),
    license: text(formData, 'license'),
  };
}

function isVisibility(value: string): value is ProjectVisibility {
  return (VISIBILITIES as readonly string[]).includes(value);
}

function isKind(value: string): value is ProjectKind {
  return (KINDS as readonly string[]).includes(value);
}

export function validateProjectForm(values: ProjectFormValues): ProjectValidation {
  const errors: ProjectFieldError[] = [];
  const name = values.name.trim();
  if (!name) errors.push({ field: 'name', message: 'Give the project a name.' });
  else if (name.length > NAME_MAX) errors.push({ field: 'name', message: `Keep the name to ${NAME_MAX} characters.` });

  const slug = values.slug.trim();
  if (!slug) errors.push({ field: 'slug', message: 'Choose an address for the project.' });
  else if (slug.length > SLUG_MAX) errors.push({ field: 'slug', message: `Keep the address to ${SLUG_MAX} characters.` });
  else if (!SLUG_PATTERN.test(slug)) {
    errors.push({ field: 'slug', message: 'Use lowercase letters, numbers and single dashes, for example night-market.' });
  }

  const tagline = values.tagline.trim();
  if (!tagline) errors.push({ field: 'tagline', message: 'Write a one-line tagline; it is shown in Explore.' });
  else if (tagline.length > TAGLINE_MAX) {
    errors.push({ field: 'tagline', message: `Keep the tagline to ${TAGLINE_MAX} characters.` });
  }

  const visibility = values.visibility.trim();
  if (!isVisibility(visibility)) errors.push({ field: 'visibility', message: 'Choose who can see the project.' });
  const kind = values.kind.trim();
  if (!isKind(kind)) errors.push({ field: 'kind', message: 'Choose what kind of project this is.' });

  const category = values.category.trim();
  if (category.length > CATEGORY_MAX) {
    errors.push({ field: 'category', message: `Keep the category to ${CATEGORY_MAX} characters.` });
  }
  const license = values.license.trim();
  if (license.length > LICENSE_MAX) {
    errors.push({ field: 'license', message: `Keep the license identifier to ${LICENSE_MAX} characters.` });
  }

  if (errors.length > 0 || !isVisibility(visibility) || !isKind(kind)) return { ok: false, errors };
  const input: CreateProjectInput = {
    name,
    slug,
    tagline,
    descriptionMarkdown: values.description,
    visibility,
    kind,
  };
  if (category) input.category = category;
  if (license) input.licenseSpdx = license;
  return { ok: true, input };
}

/**
 * The owner-confirmed creator publication catalog, in the words the form shows
 * behind "Upcoming creator plans". It counts active published campaigns, not
 * projects created or people joining. Nothing in this interface reads a plan,
 * counts slots, archives a campaign or opens a checkout yet.
 */
export const CREATOR_PLAN_LINES: readonly string[] = [
  'One active published campaign is free.',
  'Creator plan: $25/month includes three active published campaigns.',
  'Each further active published campaign is $10/month.',
  'Archiving a campaign will free its slot.',
];

/** The one caveat shown with the catalog. Plain words, no integration terms. */
export const CREATOR_PLAN_STATUS =
  'Creator pricing is a quote; checkout is not active. The current free beta account allows three active owned projects. Campaign publication limits will apply when creator plans launch. Joining is free.';

/**
 * What a public project needs before token crowdfunding can open. Creating a
 * project records a declared license at most; it does not verify a repository,
 * and the form never claims otherwise.
 */
export const CROWDFUNDING_PREREQUISITE =
  'Creating a project does not publish a token campaign. Crowdfunding needs an open-source license and a public GitHub repository, confirmed later by the maintainers.';

/**
 * The commercial consequence of creating this project, in one line. Creation
 * is free for every visibility and kind, and it starts no plan. Kind never
 * changes the answer: an open-source kind is not a discount and a commercial
 * kind is not a charge. Public visibility is where the upcoming creator plans
 * will apply, so that choice says what publication would still require.
 */
export function pricingSentence(values: Pick<ProjectFormValues, 'visibility' | 'kind'>): string {
  if (values.visibility === 'PUBLIC') {
    return 'Free to create. Nothing is charged, no creator plan starts and no token campaign is published.';
  }
  return 'Free to create. Nothing is charged and no plan starts.';
}

/** Server rejection codes from `createProject`, worded for the form. Other errors are not handled here. */
export function rejectionMessage(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): { reason: ProjectRejection; message: string } {
  if (code === 'CONFLICT') {
    return { reason: 'conflict', message: 'That address is already taken. Choose a different slug.' };
  }
  if (code === 'QUOTA_EXCEEDED') {
    // The server counts active owned projects. That is the current creation limit,
    // not the upcoming creator plan, and the interface has no archive action to offer.
    const used = typeof details.used === 'number' ? details.used : null;
    const max = typeof details.max === 'number' ? details.max : null;
    return {
      reason: 'quota',
      message:
        used !== null && max !== null
          ? `The current limit is ${max} active owned ${max === 1 ? 'project' : 'projects'} per account and you already own ${used}. This is a project limit, not the upcoming creator plan.`
          : 'You have reached the current limit of active owned projects for your account. This is a project limit, not the upcoming creator plan.',
    };
  }
  if (code === 'FORBIDDEN') return { reason: 'forbidden', message: message || 'You are not allowed to create this project.' };
  return { reason: 'invalid', message: message || 'The server did not accept the project.' };
}
