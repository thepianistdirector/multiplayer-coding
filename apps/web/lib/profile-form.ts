/**
 * Pure helpers for the profile settings form and the public profile.
 *
 * No React and no runtime import from the server package: the client form, the
 * route-local server action and the Node Vitest environment share these rules.
 * Types from `@multiplayer/server` are imported as types only; the write limits
 * arrive from the server page as a serialized prop.
 *
 * The rules here mirror T066's `parseProfileDetailsPatch` so ordinary mistakes are
 * reported before a request; the server remains authoritative. A save submits
 * exactly the dirty fields as the patch and the original saved values of those
 * same fields as `expected`, which is the T066 optional-expected contract.
 */
import type { AppContract, PublicProfileView } from '@multiplayer/server';

export type ProfilePatch = Parameters<AppContract['updateProfile']>[1];

export interface ProfileLimits {
  displayName: number;
  bio: number;
  skills: number;
  links: number;
  id: number;
  skillName: number;
  linkLabel: number;
  url: number;
}

export interface ProfileSkillRow {
  id: string;
  name: string;
}

export interface ProfileLinkRow {
  id: string;
  label: string;
  url: string;
}

export interface ProfileFormValues {
  displayName: string;
  bio: string;
  skills: ProfileSkillRow[];
  links: ProfileLinkRow[];
}

export type ProfileField = 'displayName' | 'bio' | 'skills' | 'links';

export const PROFILE_FIELDS: readonly ProfileField[] = ['displayName', 'bio', 'skills', 'links'];

export const PROFILE_SETTINGS_PATH = '/app/settings/profile';

export function publicProfilePath(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

/* Identifiers ------------------------------------------------------------------ */

/** Same rule as the server: caller-chosen ASCII letters, digits, underscore and dash. */
export const ROW_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** A fresh stable row id. UUIDs satisfy the server's id rule; the fallback does too. */
export function newRowId(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') return cryptoObject.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export type RowKind = 'skill' | 'link';
export type RowControl = 'name' | 'label' | 'url' | 'up' | 'down' | 'remove';

export function fieldId(field: 'displayName' | 'bio'): string {
  return `profile-${field}`;
}

export function controlId(kind: RowKind, rowId: string, control: RowControl): string {
  return `profile-${kind}-${rowId}-${control}`;
}

export function addId(kind: 'skills' | 'links'): string {
  return `profile-${kind}-add`;
}

/* Values ------------------------------------------------------------------------ */

export function emptyProfileValues(): ProfileFormValues {
  return { displayName: '', bio: '', skills: [], links: [] };
}

export function fromPublicProfile(
  view: Pick<PublicProfileView, 'displayName' | 'bio' | 'skills' | 'links'>,
): ProfileFormValues {
  return {
    displayName: view.displayName,
    bio: view.bio,
    skills: view.skills.map((row) => ({ id: row.id, name: row.name })),
    links: view.links.map((row) => ({ id: row.id, label: row.label, url: row.url })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function skillRowsFrom(value: unknown): ProfileSkillRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: ProfileSkillRow[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') return null;
    rows.push({ id: item.id, name: item.name });
  }
  return rows;
}

function linkRowsFrom(value: unknown): ProfileLinkRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: ProfileLinkRow[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.label !== 'string' ||
      typeof item.url !== 'string'
    )
      return null;
    rows.push({ id: item.id, label: item.label, url: item.url });
  }
  return rows;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function parseSkillRows(raw: string): ProfileSkillRow[] | null {
  return skillRowsFrom(parseJson(raw));
}

export function parseLinkRows(raw: string): ProfileLinkRow[] | null {
  return linkRowsFrom(parseJson(raw));
}

/** The whole set of values as one JSON document, or null when any part is malformed. */
export function parseProfileValues(raw: string): ProfileFormValues | null {
  const parsed = parseJson(raw);
  if (!isRecord(parsed) || typeof parsed.displayName !== 'string' || typeof parsed.bio !== 'string') return null;
  const skills = skillRowsFrom(parsed.skills);
  const links = linkRowsFrom(parsed.links);
  if (!skills || !links) return null;
  return { displayName: parsed.displayName, bio: parsed.bio, skills, links };
}

/**
 * Browsers submit a textarea with CRLF line endings while its live value uses LF.
 * The saved bio keeps the author's LF newlines exactly; only the line-ending form
 * is folded here so a submission compares equal to what was typed.
 */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * The bio to hold against `storedBio`, given text captured from the browser. A
 * browser folds a saved CRLF bio to LF in the textarea and back to CRLF on submit,
 * so a bio nobody touched can arrive in a different line-ending form. When the two
 * differ only in CR/CRLF-versus-LF, the stored bytes are kept exactly, so an
 * untouched bio never reads as dirty and is never rewritten. Any real edit takes
 * the usual LF-normalized form.
 */
export function retainStoredBio(captured: string, storedBio: string): string {
  const normalized = normalizeNewlines(captured);
  return normalized === normalizeNewlines(storedBio) ? storedBio : normalized;
}

/**
 * Hidden field the client form sends only while its bio is dirty against its
 * baseline. It is write intent alone: the server then folds the submitted bio to
 * LF instead of retaining the stored bytes, so a draft kept through Reload that
 * differs from the fresh bio only in line endings is still written and confirmed
 * against that exact baseline. It never touches the baseline, `expected`, or
 * validation. A form without it (no JS, or a clean bio) keeps retention.
 */
export const BIO_INTENT_FIELD = 'bioIntent';

/** The submitted bio to compare and write: an explicit intent takes the edit path, otherwise retention. */
export function submittedBio(captured: string, storedBio: string, intent: boolean): string {
  return intent ? normalizeNewlines(captured) : retainStoredBio(captured, storedBio);
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export type ProfileSubmission =
  | { ok: true; draft: ProfileFormValues; baseline: ProfileFormValues }
  | { ok: false; message: string };

export const PROFILE_FORM_UNREADABLE = 'The form could not be read. Reload the page; nothing was saved.';

/**
 * The typed draft and the saved values the page loaded, exactly as submitted. The
 * baseline is what the person saw, so it is what a save must be compared against.
 */
export function readProfileSubmission(formData: FormData): ProfileSubmission {
  const skills = parseSkillRows(text(formData, 'skills'));
  const links = parseLinkRows(text(formData, 'links'));
  const baseline = parseProfileValues(text(formData, 'baseline'));
  if (!skills || !links || !baseline) return { ok: false, message: PROFILE_FORM_UNREADABLE };
  return {
    ok: true,
    draft: {
      displayName: text(formData, 'displayName'),
      bio: submittedBio(text(formData, 'bio'), baseline.bio, text(formData, BIO_INTENT_FIELD) === '1'),
      skills,
      links,
    },
    baseline,
  };
}

/* Validation --------------------------------------------------------------------- */

export interface ProfileFieldError {
  field: ProfileField;
  /** DOM id of the control the message is about; the summary links there. */
  target: string;
  message: string;
}

function hasUnsupportedText(value: string): boolean {
  if (value.includes('\0')) return true;
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff) return true;
  }
  return false;
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

/** Why a text value would be refused, or null. `empty` allows blank text, as for the bio. */
export function textProblem(value: string, max: number, what: string, empty = false): string | null {
  if (!empty && value.trim().length === 0) return `Enter ${what}.`;
  if (value.length > max) return `Keep ${what} to ${max} characters.`;
  if (hasUnsupportedText(value)) return `Remove unsupported characters from ${what}.`;
  return null;
}

/** Same acceptance as the server: a full http(s) address without credentials. */
export function linkUrlProblem(url: string, max: number): string | null {
  if (url.trim().length === 0) return 'Enter an address.';
  if (url.length > max) return `Keep the address to ${max} characters.`;
  if (hasUnsupportedText(url) || hasControlCharacters(url)) return 'Remove unsupported characters from the address.';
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
  ) {
    return 'Use an http(s) address without credentials.';
  }
  return null;
}

/** The server's canonical spelling of an address, or the text itself when it does not parse. */
export function canonicalUrl(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

/** A saved address the public page may link to: http(s) without credentials, else null. */
export function safeLinkHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function rowIdProblem(id: string, max: number): string | null {
  if (id.length === 0 || id.length > max || !ROW_ID_PATTERN.test(id)) return 'Reload the page; this row has an invalid id.';
  return null;
}

/**
 * Problems in `fields` only; every field by default. A save validates exactly the
 * dirty fields, because the server checks only what a patch writes: a profile
 * saved before the limits existed may hold an empty name or an over-long bio, and
 * an edit that leaves those fields alone is still accepted by `updateProfile`.
 * A changed collection is always checked whole: item rules and the count limit.
 */
export function validateProfileForm(
  values: ProfileFormValues,
  limits: ProfileLimits,
  fields: readonly ProfileField[] = PROFILE_FIELDS,
): ProfileFieldError[] {
  const errors: ProfileFieldError[] = [];
  const push = (field: ProfileField, target: string, message: string | null) => {
    if (message) errors.push({ field, target, message });
  };

  if (fields.includes('displayName')) {
    push('displayName', fieldId('displayName'), textProblem(values.displayName, limits.displayName, 'a name'));
  }
  if (fields.includes('bio')) push('bio', fieldId('bio'), textProblem(values.bio, limits.bio, 'the bio', true));

  if (fields.includes('skills')) {
    if (values.skills.length > limits.skills) push('skills', addId('skills'), `Keep to ${limits.skills} skills.`);
    const skillIds = new Set<string>();
    for (const row of values.skills) {
      const target = controlId('skill', row.id, 'name');
      push('skills', target, rowIdProblem(row.id, limits.id));
      if (skillIds.has(row.id)) push('skills', target, 'Reload the page; a skill row is duplicated.');
      skillIds.add(row.id);
      push('skills', target, textProblem(row.name, limits.skillName, 'a skill'));
    }
  }

  if (fields.includes('links')) {
    if (values.links.length > limits.links) push('links', addId('links'), `Keep to ${limits.links} links.`);
    const linkIds = new Set<string>();
    for (const row of values.links) {
      const labelTarget = controlId('link', row.id, 'label');
      push('links', labelTarget, rowIdProblem(row.id, limits.id));
      if (linkIds.has(row.id)) push('links', labelTarget, 'Reload the page; a link row is duplicated.');
      linkIds.add(row.id);
      push('links', labelTarget, textProblem(row.label, limits.linkLabel, 'a label'));
      push('links', controlId('link', row.id, 'url'), linkUrlProblem(row.url, limits.url));
    }
  }
  return errors;
}

/* Comparison ---------------------------------------------------------------------- */

export function skillsEqual(a: readonly ProfileSkillRow[], b: readonly ProfileSkillRow[]): boolean {
  return a.length === b.length && a.every((row, index) => row.id === b[index]!.id && row.name === b[index]!.name);
}

/** Order, ids and labels must match; addresses compare in their canonical spelling. */
export function linksEqual(a: readonly ProfileLinkRow[], b: readonly ProfileLinkRow[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (row, index) =>
        row.id === b[index]!.id &&
        row.label === b[index]!.label &&
        canonicalUrl(row.url) === canonicalUrl(b[index]!.url),
    )
  );
}

export function fieldEqual(field: ProfileField, a: ProfileFormValues, b: ProfileFormValues): boolean {
  if (field === 'skills') return skillsEqual(a.skills, b.skills);
  if (field === 'links') return linksEqual(a.links, b.links);
  return a[field] === b[field];
}

export function dirtyFields(baseline: ProfileFormValues, draft: ProfileFormValues): ProfileField[] {
  return PROFILE_FIELDS.filter((field) => !fieldEqual(field, baseline, draft));
}

export interface ProfileDiff {
  dirty: ProfileField[];
  /** Exactly the dirty fields, with the draft's values. */
  patch: ProfilePatch;
  /** The same fields, with the values the page loaded. Never any other field. */
  expected: ProfilePatch;
}

function copyRows(field: ProfileField, values: ProfileFormValues): ProfilePatch {
  if (field === 'skills') return { skills: values.skills.map((row) => ({ id: row.id, name: row.name })) };
  if (field === 'links') return { links: values.links.map((row) => ({ id: row.id, label: row.label, url: row.url })) };
  if (field === 'displayName') return { displayName: values.displayName };
  return { bio: values.bio };
}

export function diffProfile(baseline: ProfileFormValues, draft: ProfileFormValues): ProfileDiff {
  const dirty = dirtyFields(baseline, draft);
  let patch: ProfilePatch = {};
  let expected: ProfilePatch = {};
  for (const field of dirty) {
    patch = { ...patch, ...copyRows(field, draft) };
    expected = { ...expected, ...copyRows(field, baseline) };
  }
  return { dirty, patch, expected };
}

export interface ReloadMerge {
  /** The fresh saved values, now the comparison point for the next save. */
  baseline: ProfileFormValues;
  /** Fresh values where nothing was typed; the typed draft where something was. */
  draft: ProfileFormValues;
  /** True when every edited field already equals the saved profile: the earlier save went through. */
  persisted: boolean;
  /** Edited fields that still differ from the saved profile and were kept as typed. */
  kept: ProfileField[];
}

/**
 * After an unconfirmed or refused save, a fresh read decides what happened. Fields
 * the person edited stay as typed unless the saved profile already holds them; fields
 * they did not touch take the saved value. Nothing is written by this comparison.
 */
export function mergeReloadedProfile(
  baseline: ProfileFormValues,
  draft: ProfileFormValues,
  fresh: ProfileFormValues,
): ReloadMerge {
  const dirty = dirtyFields(baseline, draft);
  const kept = dirty.filter((field) => !fieldEqual(field, draft, fresh));
  const merged: ProfileFormValues = { ...fresh };
  for (const field of kept) {
    if (field === 'skills') merged.skills = draft.skills;
    else if (field === 'links') merged.links = draft.links;
    else merged[field] = draft[field];
  }
  return { baseline: fresh, draft: merged, persisted: dirty.length > 0 && kept.length === 0, kept };
}

/* Rows ------------------------------------------------------------------------- */

export function moveRow<T extends { id: string }>(rows: readonly T[], id: string, delta: -1 | 1): T[] {
  const index = rows.findIndex((row) => row.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= rows.length) return [...rows];
  const next = [...rows];
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row!);
  return next;
}

export function removeRow<T extends { id: string }>(rows: readonly T[], id: string): T[] {
  return rows.filter((row) => row.id !== id);
}

export function updateRow<T extends { id: string }>(rows: readonly T[], id: string, change: Partial<Omit<T, 'id'>>): T[] {
  return rows.map((row) => (row.id === id ? { ...row, ...change } : row));
}

export function newSkillRow(): ProfileSkillRow {
  return { id: newRowId(), name: '' };
}

export function newLinkRow(): ProfileLinkRow {
  return { id: newRowId(), label: '', url: '' };
}

/* Action state ------------------------------------------------------------------- */

/**
 * `conflict`: the saved profile changed since the page loaded; nothing was written.
 * `invalid`: the server refused the details; nothing was written. `forbidden`: the
 * session cannot edit this profile. `unconfirmed`: no confirmed answer arrived, so
 * whether the save happened is unknown until a fresh read says.
 */
export type ProfileRejection = 'conflict' | 'invalid' | 'forbidden' | 'unconfirmed';

export type ProfileActionState =
  | { status: 'idle' }
  | { status: 'saved'; profile: ProfileFormValues }
  | { status: 'unchanged' }
  | { status: 'invalid'; errors: ProfileFieldError[] }
  | { status: 'rejected'; reason: ProfileRejection; message: string };

export type ProfileReadState = { status: 'loaded'; profile: ProfileFormValues } | { status: 'failed'; message: string };

export const PROFILE_MESSAGES: Record<ProfileRejection, string> = {
  conflict: 'Your profile changed since this page loaded. Nothing was saved. Reload to compare, then Save again.',
  invalid: 'The server did not accept these details. Nothing was saved. Review the fields, then Save again.',
  forbidden: 'Sign in again to edit your profile. Nothing was saved.',
  unconfirmed: 'No confirmed answer arrived, so the save is unknown. Reload to compare with the saved profile.',
};

export const PROFILE_RELOAD_FAILED = 'The saved profile could not be read. Your edits are kept; try Reload again.';

/** Domain errors carry a string `code`; nothing else about an error is trusted or shown. */
export function readErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.length > 0 ? code : null;
}

export function classifyProfileError(code: string | null): ProfileRejection {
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
export function profileRejection(error: unknown): ProfileActionState {
  const reason = classifyProfileError(readErrorCode(error));
  return { status: 'rejected', reason, message: PROFILE_MESSAGES[reason] };
}

/** Client fallback for a call that never returned a result. */
export function transportRejection(): ProfileActionState {
  return { status: 'rejected', reason: 'unconfirmed', message: PROFILE_MESSAGES.unconfirmed };
}

/**
 * The save, without Next concerns. The caller authenticates `actorId` from the
 * request. Only a returned public projection counts as a save; a clean draft sends
 * nothing and is not validated: untouched fields are never in the patch, so a
 * legacy value outside today's limits is neither reported nor rewritten.
 */
export async function runProfileSave(
  app: Pick<AppContract, 'updateProfile'>,
  actorId: string,
  formData: FormData,
  limits: ProfileLimits,
): Promise<ProfileActionState> {
  const submission = readProfileSubmission(formData);
  if (!submission.ok) return { status: 'rejected', reason: 'invalid', message: submission.message };
  const { dirty, patch, expected } = diffProfile(submission.baseline, submission.draft);
  if (dirty.length === 0) return { status: 'unchanged' };
  const errors = validateProfileForm(submission.draft, limits, dirty);
  if (errors.length > 0) return { status: 'invalid', errors };
  try {
    const view = await app.updateProfile(actorId, patch, expected);
    return { status: 'saved', profile: fromPublicProfile(view) };
  } catch (error) {
    return profileRejection(error);
  }
}
