/**
 * The GitHub round trip of a project creation, on the client side only.
 *
 * Starting GitHub authorization for a creation returns an authorization URL whose
 * `state` the server issued. Before the window leaves, the form stores the exact
 * current draft under its canonical key and a closed per-tab record under that
 * exact state: who was creating (the current actor), where (personal, or one fixed
 * organization), the canonical draft key, the exact draft and an expiry. Both
 * writes are read back and compared before navigation; otherwise nothing leaves.
 * The callback sends the browser to the personal New route with the same state as
 * `attempt`; that route matches the attempt against the record for the current
 * actor, makes sure the draft is in place under its key, and only then continues
 * to the known personal or organization New route with the callback status.
 *
 * Nothing in the attempt or the record grants anything: the state is correlation
 * only, the destination route rechecks the actor and the membership itself, and
 * whether the connection was confirmed is decided by the server callback alone.
 * Anything missing, malformed, expired, incoherent, for another actor or for
 * another state fails closed. No record ever holds a token, a code or a
 * credential; file bytes never enter the draft.
 */
import { projectDraftKey, type FixedOrganization } from './organization-project-form';
import {
  isFormValues,
  readProjectDraft,
  writeProjectDraft,
  type DraftStorage,
  type ProjectDraft,
} from './project-create-form';
import { isPendingUploadRecordList, isProjectMediaList } from './project-media-form';

export const CREATION_RETURN_VERSION = 1;
export const CREATION_RETURN_PREFIX = 'tanduna:project-creation-return:';
/** How long a record stays valid beyond the server's own state expiry, so a late failed callback can still be matched. */
export const CREATION_RETURN_GRACE_MS = 20 * 60_000;
/** The most a record may live in total; the server's state is far shorter. */
export const CREATION_RETURN_MAX_MS = 40 * 60_000;
/** Clock skew tolerated before a record's creation time counts as being in the future. */
export const CREATION_RETURN_FUTURE_TOLERANCE_MS = 60_000;

/** Statuses the callback may report; anything else is treated as a failure. */
export const CREATION_RETURN_STATUSES = ['connected', 'cancelled', 'install_required', 'failed'] as const;
export type CreationReturnStatus = (typeof CREATION_RETURN_STATUSES)[number];

/**
 * The server issues `<prefix>_<base64url>` states; this bound admits those and
 * nothing that could carry a path, a query or markup.
 */
const STATE_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export interface CreationReturnRecord {
  version: typeof CREATION_RETURN_VERSION;
  /** The exact OAuth state this record is about. Correlation only. */
  state: string;
  actorId: string;
  organization: FixedOrganization | null;
  /** Always `projectDraftKey(actorId, organization?.id ?? null)`; any other key is not a record. */
  draftKey: string;
  draft: ProjectDraft;
  createdAt: number;
  expiresAt: number;
}

/** The subset of `Storage` the records need; tests pass a plain object. */
export interface ReturnStorage extends DraftStorage {
  readonly length: number;
  key(index: number): string | null;
}

/** The tab's session storage, or null when reading it is refused or there is no window. Never throws. */
export function sessionStorageOrNull(): ReturnStorage | null {
  try {
    if (typeof window === 'undefined') return null;
    const storage: unknown = window.sessionStorage;
    return storage ? (storage as ReturnStorage) : null;
  } catch {
    return null;
  }
}

export function isBoundedState(value: unknown): value is string {
  return typeof value === 'string' && STATE_PATTERN.test(value);
}

/**
 * Exactly one nonempty bounded `state` from the authorization URL the server
 * returned, or null. The start response carries the URL and an expiry only, so
 * the state is read from the URL the browser is about to visit; a URL with no
 * state, two states or an out-of-bounds one starts nothing.
 */
export function extractAuthorizationState(authorizationUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(authorizationUrl);
  } catch {
    return null;
  }
  const states = url.searchParams.getAll('state');
  if (states.length !== 1) return null;
  const state = states[0];
  return isBoundedState(state) ? state : null;
}

export function creationReturnKey(state: string): string {
  return `${CREATION_RETURN_PREFIX}${state}`;
}

/** The record's expiry: the server's state expiry plus grace, capped, never before now. */
export function creationReturnExpiry(now: number, serverExpiresAt: unknown): number {
  const base = typeof serverExpiresAt === 'number' && Number.isFinite(serverExpiresAt) && serverExpiresAt > now ? serverExpiresAt : now;
  return Math.min(base + CREATION_RETURN_GRACE_MS, now + CREATION_RETURN_MAX_MS);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFixedOrganization(value: unknown): value is FixedOrganization {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 && typeof value.slug === 'string' && value.slug.length > 0;
}

function isDraft(value: unknown): value is ProjectDraft {
  return (
    isRecord(value) &&
    value.version === 1 &&
    isFormValues(value.values) &&
    typeof value.slugEdited === 'boolean' &&
    isProjectMediaList(value.images) &&
    (value.repositoryFullName === null || typeof value.repositoryFullName === 'string') &&
    isPendingUploadRecordList(value.pendingUploads) &&
    typeof value.savedAt === 'number' &&
    Number.isFinite(value.savedAt)
  );
}

/**
 * Time-independent coherence: the key is the canonical one for the actor and
 * target, both times are finite, and the lifetime is neither negative nor longer
 * than the maximum. A record that fails this is not a record at all.
 */
export function recordShapeCoherent(record: Pick<CreationReturnRecord, 'actorId' | 'organization' | 'draftKey' | 'createdAt' | 'expiresAt'>): boolean {
  if (record.draftKey !== projectDraftKey(record.actorId, record.organization?.id ?? null)) return false;
  if (!Number.isFinite(record.createdAt) || !Number.isFinite(record.expiresAt)) return false;
  if (record.expiresAt < record.createdAt) return false;
  return record.expiresAt - record.createdAt <= CREATION_RETURN_MAX_MS;
}

/** Live now: not expired and not created in the future beyond clock tolerance. */
export function recordLive(record: Pick<CreationReturnRecord, 'createdAt' | 'expiresAt'>, now: number): boolean {
  return record.expiresAt > now && record.createdAt <= now + CREATION_RETURN_FUTURE_TOLERANCE_MS;
}

/** A well-formed, coherent record of the current version, or null. Liveness is checked by the reader. */
export function parseCreationReturnRecord(raw: unknown): CreationReturnRecord | null {
  if (!isRecord(raw)) return null;
  if (
    raw.version !== CREATION_RETURN_VERSION ||
    !isBoundedState(raw.state) ||
    typeof raw.actorId !== 'string' ||
    raw.actorId.length === 0 ||
    !(raw.organization === null || isFixedOrganization(raw.organization)) ||
    typeof raw.draftKey !== 'string' ||
    raw.draftKey.length === 0 ||
    !isDraft(raw.draft) ||
    typeof raw.createdAt !== 'number' ||
    typeof raw.expiresAt !== 'number'
  ) {
    return null;
  }
  const record: CreationReturnRecord = {
    version: CREATION_RETURN_VERSION,
    state: raw.state,
    actorId: raw.actorId,
    organization: raw.organization === null ? null : { id: raw.organization.id, slug: raw.organization.slug },
    draftKey: raw.draftKey,
    draft: raw.draft,
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt,
  };
  return recordShapeCoherent(record) ? record : null;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The draft with its top-level keys in one fixed order, so two equal drafts serialize alike. */
function canonicalDraft(draft: ProjectDraft): ProjectDraft {
  return {
    version: 1,
    values: draft.values,
    slugEdited: draft.slugEdited,
    images: draft.images,
    repositoryFullName: draft.repositoryFullName,
    pendingUploads: draft.pendingUploads,
    savedAt: draft.savedAt,
  };
}

/**
 * Writes the record and confirms it by reading it back. Only a confirmed write
 * returns true; a storage that throws, is full, or hands back something else
 * returns false, and the caller must not claim the draft is kept.
 */
export function writeCreationReturnRecord(storage: DraftStorage, record: CreationReturnRecord): boolean {
  if (!recordShapeCoherent(record)) return false;
  const key = creationReturnKey(record.state);
  try {
    storage.setItem(key, JSON.stringify(record));
    const raw = storage.getItem(key);
    if (typeof raw !== 'string') return false;
    const parsed = parseCreationReturnRecord(JSON.parse(raw));
    return parsed !== null && sameJson(parsed, record);
  } catch {
    return false;
  }
}

/**
 * Writes the draft under its key and confirms it by reading back exactly what was
 * written. `writeProjectDraft` itself swallows storage failures, so the read-back
 * is the only proof; a storage that drops or alters the write returns false.
 */
export function writeDraftConfirmed(
  storage: DraftStorage,
  key: string,
  draft: Omit<ProjectDraft, 'version' | 'savedAt'>,
  savedAt: number,
): boolean {
  try {
    writeProjectDraft(storage, key, draft, savedAt);
    const expected: ProjectDraft = { version: 1, savedAt, ...draft };
    const readBack = readProjectDraft(storage, key);
    return readBack !== null && sameJson(canonicalDraft(readBack), canonicalDraft(expected));
  } catch {
    return false;
  }
}

/** The stored record for exactly this state while it is coherent and live, or null. */
export function readCreationReturnRecord(storage: DraftStorage, state: string, now = Date.now()): CreationReturnRecord | null {
  if (!isBoundedState(state)) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(creationReturnKey(state));
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: CreationReturnRecord | null;
  try {
    parsed = parseCreationReturnRecord(JSON.parse(raw));
  } catch {
    return null;
  }
  if (!parsed || parsed.state !== state || !recordLive(parsed, now)) return null;
  return parsed;
}

export function removeCreationReturnRecord(storage: DraftStorage, state: string): void {
  try {
    storage.removeItem(creationReturnKey(state));
  } catch {
    /* Nothing to remove. */
  }
}

/**
 * Removes expired, future-dated, incoherent or unreadable records, and any record
 * `alsoRemove` selects. Called when a creation page mounts and when a creation is
 * confirmed, so no record outlives its use; a valid record for another attempt or
 * tab is kept. A missing or refusing storage cleans nothing and never throws.
 */
export function pruneCreationReturnRecords(
  storage: ReturnStorage | null,
  now = Date.now(),
  alsoRemove: (record: CreationReturnRecord) => boolean = () => false,
): number {
  if (!storage) return 0;
  const doomed: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key || !key.startsWith(CREATION_RETURN_PREFIX)) continue;
      const raw = storage.getItem(key);
      let record: CreationReturnRecord | null = null;
      try {
        record = raw ? parseCreationReturnRecord(JSON.parse(raw)) : null;
      } catch {
        record = null;
      }
      if (!record || !recordLive(record, now) || key !== creationReturnKey(record.state) || alsoRemove(record)) doomed.push(key);
    }
    for (const key of doomed) storage.removeItem(key);
  } catch {
    /* Storage unavailable: nothing to clean. */
  }
  return doomed.length;
}

/* Leaving for GitHub -------------------------------------------------------------- */

export interface CreationContinuationInput {
  state: string;
  actorId: string;
  organization: FixedOrganization | null;
  /** The draft exactly as the form holds it now. */
  draft: Omit<ProjectDraft, 'version' | 'savedAt'>;
  now: number;
  /** The server's state expiry from the start response, when readable. */
  serverExpiresAt: unknown;
}

/**
 * Stores the exact current draft under its canonical key and the closed record
 * under the state, confirming both by reading them back. Returns the record only
 * when both are confirmed; otherwise null, and the caller keeps every control and
 * does not navigate. A refused or missing storage is a failure like any other.
 */
export function persistCreationContinuation(storage: DraftStorage | null, input: CreationContinuationInput): CreationReturnRecord | null {
  if (!storage || !isBoundedState(input.state) || !input.actorId) return null;
  const draftKey = projectDraftKey(input.actorId, input.organization?.id ?? null);
  try {
    if (!writeDraftConfirmed(storage, draftKey, input.draft, input.now)) return null;
    const record: CreationReturnRecord = {
      version: CREATION_RETURN_VERSION,
      state: input.state,
      actorId: input.actorId,
      organization: input.organization,
      draftKey,
      draft: { version: 1, savedAt: input.now, ...input.draft },
      createdAt: input.now,
      expiresAt: creationReturnExpiry(input.now, input.serverExpiresAt),
    };
    return writeCreationReturnRecord(storage, record) ? record : null;
  } catch {
    return null;
  }
}

/* Callback query ------------------------------------------------------------------ */

export interface CallbackAttempt {
  attempt: string;
  status: CreationReturnStatus;
}

/**
 * How the personal New route reads its query. `absent` is an ordinary visit and
 * shows the form. Any present `attempt`, however malformed (empty, out of bounds,
 * repeated), is a callback that must never fall through to the form: `invalid`
 * fails closed on the spot, `attempt` is resolved against the tab's record.
 */
export type CallbackQuery =
  | { kind: 'absent' }
  | { kind: 'invalid' }
  | { kind: 'attempt'; attempt: string; status: CreationReturnStatus };

export function isCreationReturnStatus(value: unknown): value is CreationReturnStatus {
  return typeof value === 'string' && (CREATION_RETURN_STATUSES as readonly string[]).includes(value);
}

export function classifyCallbackQuery(query: {
  github?: string | string[] | undefined;
  attempt?: string | string[] | undefined;
}): CallbackQuery {
  const attempt = query.attempt;
  if (attempt === undefined) return { kind: 'absent' };
  if (!isBoundedState(attempt)) return { kind: 'invalid' };
  const status = query.github;
  return { kind: 'attempt', attempt, status: isCreationReturnStatus(status) ? status : 'failed' };
}

/** The bounded attempt with its allowlisted status, or null when none is usable. Absence and malformation both give null. */
export function parseCallbackAttempt(query: { github?: string | string[] | undefined; attempt?: string | string[] | undefined }): CallbackAttempt | null {
  const classified = classifyCallbackQuery(query);
  return classified.kind === 'attempt' ? { attempt: classified.attempt, status: classified.status } : null;
}

/* Resolution ----------------------------------------------------------------------- */

export type CreationReturnResolution =
  | { kind: 'continue'; href: string; record: CreationReturnRecord }
  | { kind: 'failed' };

/**
 * Where a callback attempt continues: the known personal or organization New
 * route with the callback status, and only when the record for exactly this
 * attempt belongs to the current actor, is coherent and live. The attempt itself
 * is not forwarded; the destination's own server reads decide what is shown.
 */
export function resolveCreationReturn(input: {
  attempt: string;
  status: CreationReturnStatus;
  actorId: string;
  record: CreationReturnRecord | null;
  now?: number;
}): CreationReturnResolution {
  const { attempt, status, actorId, record } = input;
  const now = input.now ?? Date.now();
  if (!record || !isBoundedState(attempt) || record.state !== attempt) return { kind: 'failed' };
  if (!actorId || record.actorId !== actorId) return { kind: 'failed' };
  if (!recordShapeCoherent(record) || !recordLive(record, now)) return { kind: 'failed' };
  if (!isCreationReturnStatus(status)) return { kind: 'failed' };
  const base = record.organization ? `/o/${encodeURIComponent(record.organization.slug)}/projects/new` : '/app/projects/new';
  return { kind: 'continue', href: `${base}?github=${status}`, record };
}

/**
 * Makes sure the draft the record carries is available under its key before the
 * destination mounts. A draft already there that is at least as new as the
 * record's is kept untouched, so a later attempt never overwrites newer typing
 * with older words. An older or missing draft is replaced by the record's exact
 * draft and read back; only a confirmed read-back counts. Never throws.
 */
export function restoreCreationDraft(storage: DraftStorage, record: CreationReturnRecord): boolean {
  try {
    const existing = readProjectDraft(storage, record.draftKey);
    if (existing && existing.savedAt >= record.draft.savedAt) return true;
    const { values, slugEdited, images, repositoryFullName, pendingUploads, savedAt } = record.draft;
    return writeDraftConfirmed(storage, record.draftKey, { values, slugEdited, images, repositoryFullName, pendingUploads }, savedAt);
  } catch {
    return false;
  }
}

/**
 * The whole return in one step: read the record for this attempt, resolve it for
 * the current actor, and confirm the draft is in place. Anything that fails, from
 * a refused storage to a dropped draft write, is `failed`; the record is left as
 * it is, so the same attempt can be resolved again after the cause is gone.
 */
export function continueCreationReturn(
  storage: DraftStorage | null,
  input: { attempt: string; status: CreationReturnStatus; actorId: string; now?: number },
): CreationReturnResolution {
  if (!storage) return { kind: 'failed' };
  try {
    const now = input.now ?? Date.now();
    const record = readCreationReturnRecord(storage, input.attempt, now);
    const resolution = resolveCreationReturn({ ...input, record, now });
    if (resolution.kind !== 'continue') return resolution;
    if (!restoreCreationDraft(storage, resolution.record)) return { kind: 'failed' };
    return resolution;
  } catch {
    return { kind: 'failed' };
  }
}
