import { makeNonce, resolveSavedDraft } from './conversation-form';

/** Text and retry identity only. Browser storage is accessed lazily, never during module import. */
export interface ConversationDraft {
  body: string;
  nonce: string;
}
export type ConversationDraftPersistence = 'stored' | 'memory' | 'stale';

const STORAGE_KEY = 'tanduna:conversation-drafts:v1';
const MAX_DRAFTS = 20;
const drafts = new Map<string, ConversationDraft>();
let currentActor: string | null | undefined;
let loaded = false;
let readFailed = false;
let generation = 0;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function emptyStorage(target: Storage): boolean {
  try {
    target.removeItem(STORAGE_KEY);
    return true;
  } catch {
    try {
      // A denied remove must not leave a recoverable old draft when overwrite still works.
      target.setItem(STORAGE_KEY, JSON.stringify({ actorId: null, entries: [] }));
      return true;
    } catch {
      // If both operations are denied, erasure across a future reload cannot be guaranteed.
      return false;
    }
  }
}

function validSnapshot(value: unknown): value is {
  actorId: string | null;
  entries: Array<[string, ConversationDraft]>;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const snapshot = value as Record<string, unknown>;
  if (Object.keys(snapshot).some((key) => !['actorId', 'entries'].includes(key))) return false;
  if (snapshot.actorId !== null && (typeof snapshot.actorId !== 'string' || !snapshot.actorId))
    return false;
  if (!Array.isArray(snapshot.entries) || snapshot.entries.length > MAX_DRAFTS) return false;
  if (snapshot.actorId === null && snapshot.entries.length > 0) return false;
  const destinations = new Set<string>();
  return snapshot.entries.every((entry: unknown) => {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || !entry[0])
      return false;
    if (destinations.has(entry[0])) return false;
    destinations.add(entry[0]);
    const draft = entry[1] as unknown;
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return false;
    const fields = draft as Record<string, unknown>;
    return (
      Object.keys(fields).every((key) => ['body', 'nonce'].includes(key)) &&
      typeof fields.body === 'string' &&
      typeof fields.nonce === 'string' &&
      fields.nonce.trim().length > 0
    );
  });
}

function load(): void {
  if (loaded) return;
  loaded = true;
  generation++;
  const target = storage();
  if (!target) {
    readFailed = true;
    return;
  }
  let raw: string | null;
  try {
    raw = target.getItem(STORAGE_KEY);
  } catch {
    // Do not overwrite unreadable prior state with an invented empty snapshot.
    readFailed = true;
    return;
  }
  if (raw === null) return;
  try {
    const snapshot: unknown = JSON.parse(raw);
    if (!validSnapshot(snapshot)) throw new Error('Invalid draft snapshot');
    currentActor = snapshot.actorId;
    for (const [destination, value] of snapshot.entries) drafts.set(destination, { ...value });
  } catch {
    emptyStorage(target);
  }
}

function persist(): ConversationDraftPersistence {
  if (readFailed) return 'memory';
  const target = storage();
  if (!target) return 'memory';
  try {
    target.setItem(
      STORAGE_KEY,
      JSON.stringify({ actorId: currentActor ?? null, entries: [...drafts] }),
    );
    return 'stored';
  } catch {
    // Invalidate an older durable copy rather than silently restoring stale or already-sent text.
    emptyStorage(target);
    return 'memory';
  }
}

function actorScope(actorId: string): void {
  load();
  if (currentActor !== actorId) {
    drafts.clear();
    currentActor = actorId;
    generation++;
    persist();
  }
}

export function conversationDraftGeneration(): number {
  return generation;
}

export function isCurrentConversationDraft(actorId: string, expectedGeneration: number): boolean {
  return currentActor === actorId && generation === expectedGeneration;
}

export function readConversationDraft(
  actorId: string,
  destination: string,
): ConversationDraft | null {
  actorScope(actorId);
  const value = drafts.get(destination);
  return value ? { ...value } : null;
}

export function keepConversationDraft(
  actorId: string,
  destination: string,
  value: ConversationDraft,
  expectedGeneration?: number,
): ConversationDraftPersistence {
  if (expectedGeneration !== undefined) {
    if (!isCurrentConversationDraft(actorId, expectedGeneration)) return 'stale';
  } else actorScope(actorId);
  const previous = drafts.get(destination);
  drafts.delete(destination);
  if (drafts.size >= MAX_DRAFTS) drafts.delete(drafts.keys().next().value!);
  drafts.set(destination, { body: value.body, nonce: value.nonce });
  if (readFailed && (value.body !== '' || previous?.body)) {
    const target = storage();
    if (target) emptyStorage(target);
  }
  return persist();
}

/** Only a confirmed result for the current attempt may replace that destination's draft. */
export function confirmConversationDraft(
  actorId: string,
  destination: string,
  submittedNonce: string,
  savedBody: string,
  expectedGeneration: number,
): {
  draft: ConversationDraft;
  cleared: boolean;
  persistence: ConversationDraftPersistence;
} | null {
  if (!isCurrentConversationDraft(actorId, expectedGeneration)) return null;
  const current = drafts.get(destination);
  if (!current || current.nonce !== submittedNonce) return null;
  const cleared = resolveSavedDraft(savedBody, current.body) === 'clear';
  const draft = { body: cleared ? '' : current.body, nonce: makeNonce() };
  const persistence = keepConversationDraft(actorId, destination, draft, expectedGeneration);
  return { draft, cleared, persistence };
}

/** Clear only this feature, after observed sign-out/account state, without changing the session. */
export function clearConversationDrafts(expectedGeneration?: number): ConversationDraftPersistence {
  if (expectedGeneration !== undefined && generation !== expectedGeneration) return 'stale';
  loaded = true;
  readFailed = false;
  drafts.clear();
  currentActor = null;
  generation++;
  const target = storage();
  return target && emptyStorage(target) ? 'stored' : 'memory';
}
