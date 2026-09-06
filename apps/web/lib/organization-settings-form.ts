/**
 * Pure helpers for the organization settings form and the organization overview.
 *
 * No React and no runtime import from the server package: the client form, the
 * route-local server action and the Node Vitest environment share these rules.
 * Types from `@multiplayer/server` are imported as types only; the write limits
 * (name 100, description 4000, website 2048) arrive from the server page as a
 * serialized prop.
 *
 * The rules mirror T068's `parseOrganizationDetailsPatch` so ordinary mistakes are
 * reported before a request; the server remains authoritative. A save submits
 * exactly the dirty fields as the patch and the loaded values of those same fields
 * as `expected`, which is the T068 compare-and-set contract: the expected keys are
 * exactly the patch keys, never any other field.
 */
import type { AppContract, Organization } from '@multiplayer/server';
import {
  canonicalUrl,
  normalizeNewlines,
  readErrorCode,
  safeLinkHref,
  textProblem,
} from './profile-form';

export type OrganizationPatch = Parameters<AppContract['updateOrganizationDetails']>[2];

export interface OrganizationLimits {
  name: number;
  description: number;
  websiteUrl: number;
}

/** `websiteUrl` is null when the organization has no website; the input shows null as blank. */
export interface OrganizationFormValues {
  name: string;
  description: string;
  websiteUrl: string | null;
}

export type OrganizationField = 'name' | 'description' | 'websiteUrl';

export const ORGANIZATION_FIELDS: readonly OrganizationField[] = [
  'name',
  'description',
  'websiteUrl',
];

export function organizationPath(slug: string): string {
  return `/o/${slug}`;
}

export function organizationSettingsPath(slug: string): string {
  return `/o/${slug}/settings`;
}

export function fieldId(field: OrganizationField): string {
  return `organization-${field}`;
}

/* Ownership ---------------------------------------------------------------------- */

/**
 * The person is the owner only when their own user id appears in the member list
 * with the owner role. The server repeats this check on every write; the page uses
 * it to decide whether to offer the settings link at all.
 */
export function isOrganizationOwner(
  members: readonly { userId: string; role: string }[],
  userId: string | null,
): boolean {
  if (!userId) return false;
  return members.some((member) => member.userId === userId && member.role === 'ORG_OWNER');
}

/* Values ------------------------------------------------------------------------ */

export function fromOrganization(
  org: Pick<Organization, 'name' | 'description' | 'websiteUrl'>,
): OrganizationFormValues {
  return { name: org.name, description: org.description, websiteUrl: org.websiteUrl };
}

/** A saved website the overview may link to: http(s) without credentials, else null. */
export function organizationWebsiteHref(websiteUrl: string | null): string | null {
  return websiteUrl === null ? null : safeLinkHref(websiteUrl);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function valuesFrom(value: unknown): OrganizationFormValues | null {
  if (
    !isRecord(value) ||
    typeof value.name !== 'string' ||
    typeof value.description !== 'string' ||
    !(typeof value.websiteUrl === 'string' || value.websiteUrl === null)
  )
    return null;
  return { name: value.name, description: value.description, websiteUrl: value.websiteUrl };
}

/** The saved values as one JSON document, or null when malformed. */
export function parseOrganizationValues(raw: string): OrganizationFormValues | null {
  try {
    return valuesFrom(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** An empty website input means "no website"; the field is cleared explicitly with an empty value. */
export function websiteFromInput(text: string): string | null {
  return text === '' ? null : text;
}

/**
 * Exactly one string entry, or null. A missing, duplicated or file entry is not a
 * value the form produced: substituting '' for a missing description or website
 * would turn a damaged submission into a request to clear saved content.
 */
function text(formData: FormData, name: string): string | null {
  const entries = formData.getAll(name);
  if (entries.length !== 1) return null;
  const value = entries[0];
  return typeof value === 'string' ? value : null;
}

export type OrganizationSubmission =
  | {
      ok: true;
      slug: string;
      draft: OrganizationFormValues;
      baseline: OrganizationFormValues;
      /** Fields a reload kept as typed; they compare exactly, not with folded line endings. */
      exact: OrganizationField[];
    }
  | { ok: false; message: string };

/** The optional `edited` marker: absent means none; present, it must be a JSON list of known field names. */
function exactFieldsFrom(formData: FormData): OrganizationField[] | null {
  const entries = formData.getAll('edited');
  if (entries.length === 0) return [];
  const raw = entries[0];
  if (entries.length !== 1 || typeof raw !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const fields: OrganizationField[] = [];
  for (const item of parsed) {
    if (
      !(ORGANIZATION_FIELDS as readonly unknown[]).includes(item) ||
      fields.includes(item as OrganizationField)
    )
      return null;
    fields.push(item as OrganizationField);
  }
  return fields;
}

export const ORGANIZATION_FORM_UNREADABLE =
  'The form could not be read. Reload the page; nothing was saved.';

/**
 * The typed draft and the saved values the page loaded, exactly as submitted. The
 * baseline is what the person saw, so it is what a save must be compared against.
 * Every editable field must be present exactly once as text; an empty description
 * or website is a legitimate value, an absent one is not. Fields the framework adds
 * for its own use are ignored and never widen what may be edited. Only the
 * description's line-ending form is folded: browsers submit a textarea with CRLF
 * while its live value uses LF.
 */
export function readOrganizationSubmission(formData: FormData): OrganizationSubmission {
  const slug = text(formData, 'slug');
  const rawBaseline = text(formData, 'baseline');
  const name = text(formData, 'name');
  const description = text(formData, 'description');
  const websiteUrl = text(formData, 'websiteUrl');
  const exact = exactFieldsFrom(formData);
  if (
    !slug ||
    rawBaseline === null ||
    name === null ||
    description === null ||
    websiteUrl === null ||
    exact === null
  )
    return { ok: false, message: ORGANIZATION_FORM_UNREADABLE };
  const baseline = parseOrganizationValues(rawBaseline);
  if (!baseline) return { ok: false, message: ORGANIZATION_FORM_UNREADABLE };
  return {
    ok: true,
    slug,
    draft: {
      name,
      description: normalizeNewlines(description),
      websiteUrl: websiteFromInput(websiteUrl),
    },
    baseline,
    exact,
  };
}

/* Validation --------------------------------------------------------------------- */

export interface OrganizationFieldError {
  field: OrganizationField;
  /** DOM id of the control the message is about; the summary links there. */
  target: string;
  message: string;
}

function hasSurrogateOrNul(value: string): boolean {
  if (value.includes('\0')) return true;
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff) return true;
  }
  return false;
}

/** Same as the server's website rule: no whitespace or control characters anywhere. */
function hasWhitespaceOrControl(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 32 || code === 127) return true;
  }
  return false;
}

/** Why a website would be refused, or null. A null website is always accepted. */
export function websiteProblem(url: string | null, max: number): string | null {
  if (url === null) return null;
  if (url.trim().length === 0) return 'Enter a full http(s) address, or clear the field.';
  if (url.length > max) return `Keep the address to ${max} characters.`;
  if (hasSurrogateOrNul(url) || hasWhitespaceOrControl(url))
    return 'Remove spaces and unsupported characters from the address.';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Enter a full http(s) address.';
  }
  if (
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
    parsed.username ||
    parsed.password ||
    parsed.href.length > max
  )
    return 'Use an http(s) address without credentials.';
  return null;
}

/**
 * Problems in `fields` only; every field by default. A save validates exactly the
 * dirty fields, because the server checks only what a patch writes: an organization
 * saved before the limits existed may hold an empty or over-long name, and an edit
 * that leaves that field alone is still accepted by `updateOrganizationDetails`.
 */
export function validateOrganizationForm(
  values: OrganizationFormValues,
  limits: OrganizationLimits,
  fields: readonly OrganizationField[] = ORGANIZATION_FIELDS,
): OrganizationFieldError[] {
  const errors: OrganizationFieldError[] = [];
  const push = (field: OrganizationField, message: string | null) => {
    if (message) errors.push({ field, target: fieldId(field), message });
  };
  if (fields.includes('name')) push('name', textProblem(values.name, limits.name, 'a name'));
  if (fields.includes('description'))
    push(
      'description',
      textProblem(values.description, limits.description, 'the description', true),
    );
  if (fields.includes('websiteUrl'))
    push('websiteUrl', websiteProblem(values.websiteUrl, limits.websiteUrl));
  return errors;
}

/* Comparison ---------------------------------------------------------------------- */

export function websitesEqual(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return canonicalUrl(a) === canonicalUrl(b);
}

/**
 * Names compare exactly. Descriptions compare with line endings folded, so a legacy
 * CRLF description that the browser shows and submits as LF is not dirty until it
 * is edited; the saved text itself is never rewritten by this comparison. Websites
 * compare in their canonical spelling, as the server stores them.
 */
export function fieldEqual(
  field: OrganizationField,
  a: OrganizationFormValues,
  b: OrganizationFormValues,
): boolean {
  if (field === 'websiteUrl') return websitesEqual(a.websiteUrl, b.websiteUrl);
  if (field === 'description')
    return normalizeNewlines(a.description) === normalizeNewlines(b.description);
  return a.name === b.name;
}

/**
 * Whether a requested value is what is held: names and descriptions byte for byte,
 * websites in canonical spelling. This is the comparison for anything the person
 * actually asked to save; `fieldEqual` is the comparison for whether they asked.
 */
export function requestedFieldEqual(
  field: OrganizationField,
  a: OrganizationFormValues,
  b: OrganizationFormValues,
): boolean {
  if (field === 'websiteUrl') return websitesEqual(a.websiteUrl, b.websiteUrl);
  return a[field] === b[field];
}

/**
 * Fields in `exact` were kept as typed by a reload and compare exactly, so a kept
 * LF description over a fresh CRLF baseline stays dirty; every other field keeps
 * the folded comparison, so an untouched legacy CRLF description is never edited.
 */
export function dirtyFields(
  baseline: OrganizationFormValues,
  draft: OrganizationFormValues,
  exact: readonly OrganizationField[] = [],
): OrganizationField[] {
  return ORGANIZATION_FIELDS.filter((field) =>
    exact.includes(field)
      ? !requestedFieldEqual(field, baseline, draft)
      : !fieldEqual(field, baseline, draft),
  );
}

/**
 * A Saved or Unchanged confirmation describes the saved baseline. The moment the
 * draft differs from it the confirmation is about an earlier draft and must go.
 */
export function confirmationStale(
  baseline: OrganizationFormValues,
  draft: OrganizationFormValues,
  exact: readonly OrganizationField[] = [],
): boolean {
  return dirtyFields(baseline, draft, exact).length > 0;
}

export interface OrganizationDiff {
  dirty: OrganizationField[];
  /** Exactly the dirty fields, with the draft's values. */
  patch: OrganizationPatch;
  /** The same fields, with the values the page loaded. Never any other field. */
  expected: OrganizationPatch;
}

function pick(field: OrganizationField, values: OrganizationFormValues): OrganizationPatch {
  if (field === 'name') return { name: values.name };
  if (field === 'description') return { description: values.description };
  return { websiteUrl: values.websiteUrl };
}

export function diffOrganization(
  baseline: OrganizationFormValues,
  draft: OrganizationFormValues,
  exact: readonly OrganizationField[] = [],
): OrganizationDiff {
  const dirty = dirtyFields(baseline, draft, exact);
  let patch: OrganizationPatch = {};
  let expected: OrganizationPatch = {};
  for (const field of dirty) {
    patch = { ...patch, ...pick(field, draft) };
    expected = { ...expected, ...pick(field, baseline) };
  }
  return { dirty, patch, expected };
}

export interface ReloadMerge {
  /** The fresh saved values, now the comparison point for the next save. */
  baseline: OrganizationFormValues;
  /** Fresh values where nothing was typed; the typed draft where something was. */
  draft: OrganizationFormValues;
  /** True when every edited field already equals the saved organization: the earlier save went through. */
  persisted: boolean;
  /** Edited fields that still differ from the saved organization and were kept as typed. */
  kept: OrganizationField[];
}

/**
 * After an unconfirmed or refused save, a fresh read decides what happened. Fields
 * the person edited stay as typed unless the saved organization already holds
 * exactly what was requested (canonical for a website); fields they did not touch
 * take the saved value. Which fields were edited is still decided with folded line
 * endings, so an untouched legacy CRLF description is not treated as an edit.
 * Nothing is written by this comparison.
 */
export function mergeReloadedOrganization(
  baseline: OrganizationFormValues,
  draft: OrganizationFormValues,
  fresh: OrganizationFormValues,
  exact: readonly OrganizationField[] = [],
): ReloadMerge {
  const dirty = dirtyFields(baseline, draft, exact);
  const kept = dirty.filter((field) => !requestedFieldEqual(field, draft, fresh));
  const merged: OrganizationFormValues = { ...fresh };
  for (const field of kept) {
    if (field === 'websiteUrl') merged.websiteUrl = draft.websiteUrl;
    else merged[field] = draft[field];
  }
  return { baseline: fresh, draft: merged, persisted: dirty.length > 0 && kept.length === 0, kept };
}

/* Response ------------------------------------------------------------------------ */

/**
 * Only the organization the server handed back confirms a save, and only when it is
 * the organization that was asked for and holds every requested value: names and
 * descriptions byte for byte (a submitted description is exact authored text, so a
 * returned copy with other line endings is not the text that was asked for), the
 * website in canonical spelling. Anything else, including a well-formed record for
 * another slug, leaves the save unconfirmed. The dirty comparison elsewhere folds
 * line endings on purpose; this check does not.
 */
export function confirmOrganizationResponse(
  slug: string,
  patch: OrganizationPatch,
  value: unknown,
): OrganizationFormValues | null {
  if (!isRecord(value) || value.slug !== slug) return null;
  const returned = valuesFrom(value);
  if (!returned) return null;
  for (const key of Object.keys(patch)) {
    if (key === 'name') {
      if (returned.name !== patch.name) return null;
    } else if (key === 'description') {
      if (returned.description !== patch.description) return null;
    } else if (key === 'websiteUrl') {
      if (!websitesEqual(returned.websiteUrl, patch.websiteUrl ?? null)) return null;
    } else {
      return null;
    }
  }
  return returned;
}

/* Action state ------------------------------------------------------------------- */

/**
 * `conflict`: the saved organization changed since the page loaded; nothing was
 * written. `invalid`: the server refused the details; nothing was written.
 * `forbidden`: the session may not edit this organization. `unconfirmed`: no
 * confirmed answer arrived, so whether the save happened is unknown until a fresh
 * read says.
 */
export type OrganizationRejection = 'conflict' | 'invalid' | 'forbidden' | 'unconfirmed';

export type OrganizationActionState =
  | { status: 'idle' }
  | { status: 'saved'; organization: OrganizationFormValues }
  | { status: 'unchanged' }
  | { status: 'invalid'; errors: OrganizationFieldError[] }
  | { status: 'rejected'; reason: OrganizationRejection; message: string };

export type OrganizationReadState =
  | { status: 'loaded'; organization: OrganizationFormValues }
  | { status: 'failed'; message: string };

export const ORGANIZATION_MESSAGES: Record<OrganizationRejection, string> = {
  conflict:
    'The organization changed since this page loaded. Nothing was saved. Reload to compare, then Save again.',
  invalid:
    'The server did not accept these details. Nothing was saved. Review the fields, then Save again.',
  forbidden: 'Sign in as the organization owner to edit these details. Nothing was saved.',
  unconfirmed:
    'No confirmed answer arrived, so the save is unknown. Reload to compare with the saved organization.',
};

export const ORGANIZATION_RELOAD_FAILED =
  'The saved organization could not be read. Your edits are kept; try Reload again.';

export function classifyOrganizationError(code: string | null): OrganizationRejection {
  switch (code) {
    case 'CONFLICT':
      return 'conflict';
    case 'INVALID_INPUT':
    case 'NOT_FOUND':
      return 'invalid';
    case 'UNAUTHORIZED':
    case 'FORBIDDEN':
      return 'forbidden';
    default:
      return 'unconfirmed';
  }
}

/** Only locally defined messages cross this boundary; error text and details never do. */
export function organizationRejection(error: unknown): OrganizationActionState {
  const reason = classifyOrganizationError(readErrorCode(error));
  return { status: 'rejected', reason, message: ORGANIZATION_MESSAGES[reason] };
}

/** Client fallback for a call that never returned a result. */
export function transportRejection(): OrganizationActionState {
  return { status: 'rejected', reason: 'unconfirmed', message: ORGANIZATION_MESSAGES.unconfirmed };
}

/**
 * The save, without Next concerns. The caller authenticates `actorId` from the
 * request; the server decides ownership. A clean draft sends nothing and is not
 * validated: untouched fields are never in the patch, so a legacy value outside
 * today's limits is neither reported nor rewritten. Only a returned organization
 * that matches the request counts as a save.
 */
export async function runOrganizationSave(
  app: Pick<AppContract, 'updateOrganizationDetails'>,
  actorId: string,
  formData: FormData,
  limits: OrganizationLimits,
): Promise<OrganizationActionState> {
  const submission = readOrganizationSubmission(formData);
  if (!submission.ok) return { status: 'rejected', reason: 'invalid', message: submission.message };
  const { dirty, patch, expected } = diffOrganization(
    submission.baseline,
    submission.draft,
    submission.exact,
  );
  if (dirty.length === 0) return { status: 'unchanged' };
  const errors = validateOrganizationForm(submission.draft, limits, dirty);
  if (errors.length > 0) return { status: 'invalid', errors };
  let returned: unknown;
  try {
    returned = await app.updateOrganizationDetails(actorId, submission.slug, patch, expected);
  } catch (error) {
    return organizationRejection(error);
  }
  const organization = confirmOrganizationResponse(submission.slug, patch, returned);
  if (!organization) return transportRejection();
  return { status: 'saved', organization };
}
