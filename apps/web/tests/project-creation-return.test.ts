import { describe, expect, it } from 'vitest';
import { emptyProjectFormValues, projectDraftKey, readProjectDraft, type ProjectDraft } from '../lib/project-create-form';
import {
  CREATION_RETURN_FUTURE_TOLERANCE_MS,
  CREATION_RETURN_GRACE_MS,
  CREATION_RETURN_MAX_MS,
  CREATION_RETURN_VERSION,
  classifyCallbackQuery,
  continueCreationReturn,
  creationReturnExpiry,
  creationReturnKey,
  extractAuthorizationState,
  isBoundedState,
  parseCallbackAttempt,
  parseCreationReturnRecord,
  persistCreationContinuation,
  pruneCreationReturnRecords,
  readCreationReturnRecord,
  recordShapeCoherent,
  removeCreationReturnRecord,
  resolveCreationReturn,
  restoreCreationDraft,
  writeCreationReturnRecord,
  writeDraftConfirmed,
  type CreationReturnRecord,
  type ReturnStorage,
} from '../lib/project-creation-return';

const NOW = 1_700_000_000_000;
const STATE = 'ghc_abcDEF123-_xyz';
const ACTOR = 'usr_founder';
const KEY = projectDraftKey(ACTOR);

type Memory = ReturnStorage & { map: Map<string, string> };

function memoryStorage(overrides: Partial<ReturnStorage> = {}): Memory {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    ...overrides,
  };
}

/** A storage whose `setItem` silently drops writes to `keys` and behaves for everything else. */
function droppingStorage(keys: string[]): Memory {
  const base = memoryStorage();
  return {
    ...base,
    get length() {
      return base.map.size;
    },
    setItem: (key, value) => {
      if (!keys.includes(key)) base.map.set(key, value);
    },
  };
}

function bareDraft(over: Partial<Omit<ProjectDraft, 'version' | 'savedAt'>> = {}): Omit<ProjectDraft, 'version' | 'savedAt'> {
  return {
    values: { ...emptyProjectFormValues(), name: 'Garden', slug: 'my-garden', tagline: 'Grow', repositoryCandidateId: 'cand-1' },
    slugEdited: true,
    images: [],
    repositoryFullName: 'octo/garden',
    pendingUploads: [{ uploadKey: 'k1', fileName: 'cover.png', byteSize: 10, uncertain: true }],
    ...over,
  };
}

function draft(over: Partial<ProjectDraft> = {}): ProjectDraft {
  return { version: 1, savedAt: NOW - 1000, ...bareDraft(), ...over };
}

function record(over: Partial<CreationReturnRecord> = {}): CreationReturnRecord {
  return {
    version: CREATION_RETURN_VERSION,
    state: STATE,
    actorId: ACTOR,
    draftKey: KEY,
    draft: draft(),
    createdAt: NOW,
    expiresAt: NOW + 30 * 60_000,
    ...over,
  };
}

describe('authorization state extraction', () => {
  it('reads exactly one bounded state from the authorization URL', () => {
    expect(extractAuthorizationState(`https://github.test/oauth?client_id=x&state=${STATE}`)).toBe(STATE);
    expect(extractAuthorizationState('https://github.test/oauth?client_id=x')).toBeNull();
    expect(extractAuthorizationState(`https://github.test/oauth?state=${STATE}&state=other`)).toBeNull();
    expect(extractAuthorizationState('https://github.test/oauth?state=')).toBeNull();
    expect(extractAuthorizationState('https://github.test/oauth?state=has%2Fslash')).toBeNull();
    expect(extractAuthorizationState(`https://github.test/oauth?state=${'a'.repeat(129)}`)).toBeNull();
    expect(extractAuthorizationState('not a url')).toBeNull();
  });

  it('bounds attempts to the token alphabet', () => {
    expect(isBoundedState(STATE)).toBe(true);
    expect(isBoundedState('')).toBe(false);
    expect(isBoundedState('a b')).toBe(false);
    expect(isBoundedState('<script>')).toBe(false);
    expect(isBoundedState(42)).toBe(false);
  });
});

describe('record coherence', () => {
  it('binds the draft key to the canonical key of the actor', () => {
    // Drafts already in people's browsers are stored under this exact key.
    expect(KEY).toBe('tanduna:new-project:usr_founder:v1');
    expect(recordShapeCoherent(record())).toBe(true);
    expect(recordShapeCoherent(record({ draftKey: 'arbitrary-key' }))).toBe(false);
    expect(recordShapeCoherent(record({ draftKey: projectDraftKey('usr_other') }))).toBe(false);
    expect(recordShapeCoherent(record({ actorId: 'usr_other' }))).toBe(false);
    expect(parseCreationReturnRecord(record({ draftKey: 'arbitrary-key' }))).toBeNull();
    expect(writeCreationReturnRecord(memoryStorage(), record({ draftKey: 'arbitrary-key' }))).toBe(false);
  });

  it('requires finite, ordered times within the maximum lifetime', () => {
    expect(recordShapeCoherent(record({ expiresAt: NOW + CREATION_RETURN_MAX_MS }))).toBe(true);
    expect(recordShapeCoherent(record({ expiresAt: NOW + CREATION_RETURN_MAX_MS + 1 }))).toBe(false);
    expect(recordShapeCoherent(record({ expiresAt: NOW - 1 }))).toBe(false);
    expect(recordShapeCoherent(record({ createdAt: Number.NaN }))).toBe(false);
    expect(recordShapeCoherent(record({ expiresAt: Number.POSITIVE_INFINITY }))).toBe(false);
    expect(parseCreationReturnRecord(record({ expiresAt: NOW + CREATION_RETURN_MAX_MS + 1 }))).toBeNull();
    expect(parseCreationReturnRecord({ ...record(), expiresAt: 'soon' })).toBeNull();
  });

  it('rejects expired and future-dated records when read and when resolved', () => {
    const storage = memoryStorage();
    storage.setItem(creationReturnKey(STATE), JSON.stringify(record()));
    expect(readCreationReturnRecord(storage, STATE, NOW)).toEqual(record());
    expect(readCreationReturnRecord(storage, STATE, NOW + 30 * 60_000)).toBeNull();
    expect(readCreationReturnRecord(storage, STATE, NOW - CREATION_RETURN_FUTURE_TOLERANCE_MS - 1)).toBeNull();
    expect(readCreationReturnRecord(storage, STATE, NOW - CREATION_RETURN_FUTURE_TOLERANCE_MS)).not.toBeNull();
    const live = { attempt: STATE, status: 'connected' as const, actorId: ACTOR };
    expect(resolveCreationReturn({ ...live, record: record(), now: NOW + 30 * 60_000 })).toEqual({ kind: 'failed' });
    expect(resolveCreationReturn({ ...live, record: record(), now: NOW - 2 * CREATION_RETURN_FUTURE_TOLERANCE_MS })).toEqual({ kind: 'failed' });
    expect(resolveCreationReturn({ ...live, record: record({ draftKey: 'arbitrary-key' }), now: NOW })).toEqual({ kind: 'failed' });
    expect(resolveCreationReturn({ ...live, record: record(), now: NOW })).toMatchObject({ kind: 'continue' });
  });
});

describe('record storage', () => {
  it('confirms a write by reading it back', () => {
    const storage = memoryStorage();
    expect(writeCreationReturnRecord(storage, record())).toBe(true);
    expect(readCreationReturnRecord(storage, STATE, NOW)).toEqual(record());
    expect(storage.map.has(creationReturnKey(STATE))).toBe(true);
  });

  it('reports failure when storage throws, drops the write or hands back something else', () => {
    const throwing = memoryStorage({
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    expect(writeCreationReturnRecord(throwing, record())).toBe(false);
    const dropping = memoryStorage({ setItem: () => undefined });
    expect(writeCreationReturnRecord(dropping, record())).toBe(false);
    expect(readCreationReturnRecord(dropping, STATE, NOW)).toBeNull();
    const altering = memoryStorage({ getItem: () => JSON.stringify(record({ actorId: 'usr_other', draftKey: projectDraftKey('usr_other') })) });
    expect(writeCreationReturnRecord(altering, record())).toBe(false);
  });

  it('reads nothing for a missing, malformed, mismatched or outdated record', () => {
    const storage = memoryStorage();
    expect(readCreationReturnRecord(storage, STATE, NOW)).toBeNull();
    storage.setItem(creationReturnKey(STATE), 'not json');
    expect(readCreationReturnRecord(storage, STATE, NOW)).toBeNull();
    storage.setItem(creationReturnKey(STATE), JSON.stringify({ ...record(), version: 2 }));
    expect(readCreationReturnRecord(storage, STATE, NOW)).toBeNull();
    storage.setItem(creationReturnKey(STATE), JSON.stringify(record({ state: 'ghc_other' })));
    expect(readCreationReturnRecord(storage, STATE, NOW)).toBeNull();
    storage.setItem(creationReturnKey(STATE), JSON.stringify({ ...record(), draft: { ...draft(), values: { name: 1 } } }));
    expect(readCreationReturnRecord(storage, STATE, NOW)).toBeNull();
    expect(readCreationReturnRecord(storage, 'bad state', NOW)).toBeNull();
    const refusing = memoryStorage({
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(readCreationReturnRecord(refusing, STATE, NOW)).toBeNull();
  });

  it('parses only the known shape and drops unknown fields', () => {
    const parsed = parseCreationReturnRecord({ ...record(), token: 'ghu_never' });
    expect(parsed).toEqual(record());
    expect(parsed).not.toHaveProperty('token');
    expect(parseCreationReturnRecord(null)).toBeNull();
    expect(parseCreationReturnRecord([])).toBeNull();
    expect(parseCreationReturnRecord({ ...record(), actorId: '' })).toBeNull();
    expect(parseCreationReturnRecord({ ...record(), draftKey: '' })).toBeNull();
  });

  it('keeps two attempts apart under their own states', () => {
    const storage = memoryStorage();
    expect(writeCreationReturnRecord(storage, record({ state: 'ghc_second' }))).toBe(true);
    expect(writeCreationReturnRecord(storage, record())).toBe(true);
    removeCreationReturnRecord(storage, 'ghc_second');
    expect(readCreationReturnRecord(storage, 'ghc_second', NOW)).toBeNull();
    expect(readCreationReturnRecord(storage, STATE, NOW)).toEqual(record());
  });

  it('prunes expired, incoherent, unreadable and selected records and leaves live ones', () => {
    const storage = memoryStorage();
    writeCreationReturnRecord(storage, record());
    writeCreationReturnRecord(storage, record({ state: 'ghc_expired', expiresAt: NOW + 1 }));
    writeCreationReturnRecord(storage, record({ state: 'ghc_done', actorId: 'usr_done', draftKey: projectDraftKey('usr_done') }));
    storage.setItem(creationReturnKey('ghc_broken'), '{');
    storage.setItem(creationReturnKey('ghc_moved'), JSON.stringify(record({ state: 'ghc_elsewhere' })));
    storage.setItem(creationReturnKey('ghc_stray'), JSON.stringify(record({ state: 'ghc_stray', draftKey: 'arbitrary-key' })));
    storage.setItem(KEY, JSON.stringify(draft()));
    expect(pruneCreationReturnRecords(storage, NOW + 2, (item) => item.actorId === 'usr_done')).toBe(5);
    expect([...storage.map.keys()].sort()).toEqual([KEY, creationReturnKey(STATE)].sort());
  });

  it('never throws from pruning a missing, refusing or broken storage', () => {
    expect(pruneCreationReturnRecords(null, NOW)).toBe(0);
    const refusing = memoryStorage({
      key: () => {
        throw new Error('SecurityError');
      },
    });
    refusing.map.set('x', 'y');
    expect(pruneCreationReturnRecords(refusing, NOW)).toBe(0);
    const unremovable = memoryStorage({
      removeItem: () => {
        throw new Error('SecurityError');
      },
    });
    unremovable.setItem(creationReturnKey('ghc_broken'), '{');
    expect(() => pruneCreationReturnRecords(unremovable, NOW)).not.toThrow();
  });

  it('bounds the expiry to the server state plus grace, never past the maximum or before now', () => {
    expect(creationReturnExpiry(NOW, NOW + 10 * 60_000)).toBe(NOW + 10 * 60_000 + CREATION_RETURN_GRACE_MS);
    expect(creationReturnExpiry(NOW, undefined)).toBe(NOW + CREATION_RETURN_GRACE_MS);
    expect(creationReturnExpiry(NOW, NOW - 5)).toBe(NOW + CREATION_RETURN_GRACE_MS);
    expect(creationReturnExpiry(NOW, NOW + 10 * 3_600_000)).toBe(NOW + CREATION_RETURN_MAX_MS);
    expect(creationReturnExpiry(NOW, Number.NaN)).toBe(NOW + CREATION_RETURN_GRACE_MS);
  });
});

describe('leaving for GitHub', () => {
  const input = (storageDraft = bareDraft()) => ({ state: STATE, actorId: ACTOR, draft: storageDraft, now: NOW, serverExpiresAt: NOW + 10 * 60_000 });

  it('stores the exact current draft under the canonical key and the record under the state, both read back', () => {
    const storage = memoryStorage();
    const stored = persistCreationContinuation(storage, input());
    expect(stored).toEqual(record({ draft: draft({ savedAt: NOW }), createdAt: NOW, expiresAt: NOW + 10 * 60_000 + CREATION_RETURN_GRACE_MS }));
    expect(readProjectDraft(storage, KEY)).toEqual(draft({ savedAt: NOW }));
    expect(readCreationReturnRecord(storage, STATE, NOW)).toEqual(stored);
  });

  it('refuses to leave when the draft write is dropped, even though an older draft is already under the key', () => {
    const storage = droppingStorage([KEY]);
    storage.map.set(KEY, JSON.stringify(draft({ savedAt: NOW - 60_000, values: { ...bareDraft().values, name: 'Older typing' } })));
    const latest = bareDraft({ values: { ...bareDraft().values, name: 'Latest typing' } });
    expect(persistCreationContinuation(storage, input(latest))).toBeNull();
    // The old draft is untouched and no record was written, so nothing claims the latest words are kept.
    expect(readProjectDraft(storage, KEY)?.values.name).toBe('Older typing');
    expect(readCreationReturnRecord(storage, STATE, NOW)).toBeNull();
  });

  it('refuses to leave when the record write is dropped or storage is missing or refusing', () => {
    const dropping = droppingStorage([creationReturnKey(STATE)]);
    expect(persistCreationContinuation(dropping, input())).toBeNull();
    expect(persistCreationContinuation(null, input())).toBeNull();
    const refusing = memoryStorage({
      setItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(persistCreationContinuation(refusing, input())).toBeNull();
    expect(persistCreationContinuation(memoryStorage(), { ...input(), state: 'bad state' })).toBeNull();
    expect(persistCreationContinuation(memoryStorage(), { ...input(), actorId: '' })).toBeNull();
  });

  it('confirms a draft write only by exact read-back', () => {
    expect(writeDraftConfirmed(memoryStorage(), KEY, bareDraft(), NOW)).toBe(true);
    expect(writeDraftConfirmed(droppingStorage([KEY]), KEY, bareDraft(), NOW)).toBe(false);
    const altering = memoryStorage({ getItem: () => JSON.stringify(draft({ savedAt: NOW, slugEdited: false })) });
    expect(writeDraftConfirmed(altering, KEY, bareDraft(), NOW)).toBe(false);
  });
});

describe('callback query', () => {
  it('separates an absent attempt from a present but unusable one', () => {
    expect(classifyCallbackQuery({})).toEqual({ kind: 'absent' });
    expect(classifyCallbackQuery({ github: 'connected' })).toEqual({ kind: 'absent' });
    expect(classifyCallbackQuery({ github: 'connected', attempt: '' })).toEqual({ kind: 'invalid' });
    expect(classifyCallbackQuery({ github: 'connected', attempt: '../new' })).toEqual({ kind: 'invalid' });
    expect(classifyCallbackQuery({ github: 'connected', attempt: [STATE, STATE] })).toEqual({ kind: 'invalid' });
    expect(classifyCallbackQuery({ github: 'connected', attempt: 'a'.repeat(129) })).toEqual({ kind: 'invalid' });
    expect(classifyCallbackQuery({ github: 'connected', attempt: STATE })).toEqual({ kind: 'attempt', attempt: STATE, status: 'connected' });
  });

  it('forwards only allowlisted statuses and reads anything else as failed', () => {
    expect(parseCallbackAttempt({ github: 'connected', attempt: STATE })).toEqual({ attempt: STATE, status: 'connected' });
    expect(parseCallbackAttempt({ github: 'cancelled', attempt: STATE })).toEqual({ attempt: STATE, status: 'cancelled' });
    expect(parseCallbackAttempt({ github: 'install_required', attempt: STATE })).toEqual({ attempt: STATE, status: 'install_required' });
    expect(parseCallbackAttempt({ github: 'failed', attempt: STATE })).toEqual({ attempt: STATE, status: 'failed' });
    expect(parseCallbackAttempt({ github: 'javascript:alert(1)', attempt: STATE })).toEqual({ attempt: STATE, status: 'failed' });
    expect(parseCallbackAttempt({ github: 'connected' })).toBeNull();
    expect(parseCallbackAttempt({ github: 'connected', attempt: '' })).toBeNull();
  });
});

describe('resolution', () => {
  it('continues to the New route with the status for a matching, live record of this actor', () => {
    for (const status of ['connected', 'cancelled', 'install_required', 'failed'] as const) {
      expect(resolveCreationReturn({ attempt: STATE, status, actorId: ACTOR, record: record(), now: NOW })).toMatchObject({
        kind: 'continue',
        href: `/app/projects/new?github=${status}`,
      });
    }
  });

  it('never forwards the attempt and fails closed for a missing, foreign or mismatched record', () => {
    const ok = resolveCreationReturn({ attempt: STATE, status: 'connected', actorId: ACTOR, record: record(), now: NOW });
    expect(ok.kind === 'continue' && ok.href.includes(STATE)).toBe(false);
    expect(resolveCreationReturn({ attempt: STATE, status: 'connected', actorId: ACTOR, record: null, now: NOW })).toEqual({ kind: 'failed' });
    expect(resolveCreationReturn({ attempt: STATE, status: 'connected', actorId: 'usr_other', record: record(), now: NOW })).toEqual({ kind: 'failed' });
    expect(resolveCreationReturn({ attempt: 'ghc_other', status: 'connected', actorId: ACTOR, record: record(), now: NOW })).toEqual({ kind: 'failed' });
    expect(resolveCreationReturn({ attempt: STATE, status: 'connected', actorId: '', record: record({ actorId: '' }), now: NOW })).toEqual({ kind: 'failed' });
  });
});

describe('returning from GitHub', () => {
  const returning = { attempt: STATE, status: 'connected' as const, actorId: ACTOR, now: NOW + 5 * 60_000 };

  it('completes a round trip with the draft in place', () => {
    const storage = memoryStorage();
    const stored = persistCreationContinuation(storage, { state: STATE, actorId: ACTOR, draft: bareDraft(), now: NOW, serverExpiresAt: NOW + 600_000 });
    expect(stored).not.toBeNull();
    expect(continueCreationReturn(storage, returning)).toMatchObject({ kind: 'continue', href: '/app/projects/new?github=connected' });
    expect(readProjectDraft(storage, stored!.draftKey)).toEqual(draft({ savedAt: NOW }));
    // A reload or a second effect run resolves the same attempt again; nothing was deleted.
    expect(continueCreationReturn(storage, returning)).toMatchObject({ kind: 'continue' });
  });

  it('fails closed without navigating when storage is missing or refuses access', () => {
    expect(continueCreationReturn(null, returning)).toEqual({ kind: 'failed' });
    const refusing = memoryStorage({
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(continueCreationReturn(refusing, returning)).toEqual({ kind: 'failed' });
  });

  it('fails closed for a valid attempt with no record, a malformed attempt, another actor and an expired record', () => {
    const storage = memoryStorage();
    expect(continueCreationReturn(storage, returning)).toEqual({ kind: 'failed' });
    writeCreationReturnRecord(storage, record());
    expect(continueCreationReturn(storage, { ...returning, attempt: 'bad attempt' })).toEqual({ kind: 'failed' });
    expect(continueCreationReturn(storage, { ...returning, actorId: 'usr_other' })).toEqual({ kind: 'failed' });
    expect(continueCreationReturn(storage, { ...returning, now: NOW + 31 * 60_000 })).toEqual({ kind: 'failed' });
    expect(readCreationReturnRecord(storage, STATE, NOW)).toEqual(record());
  });

  it('restores a missing draft from the record and refuses to continue when that restore is dropped or throws', () => {
    const storage = memoryStorage();
    writeCreationReturnRecord(storage, record());
    expect(readProjectDraft(storage, KEY)).toBeNull();
    expect(continueCreationReturn(storage, returning)).toMatchObject({ kind: 'continue' });
    expect(readProjectDraft(storage, KEY)).toEqual(draft());

    const dropping = droppingStorage([KEY]);
    dropping.map.set(creationReturnKey(STATE), JSON.stringify(record()));
    expect(continueCreationReturn(dropping, returning)).toEqual({ kind: 'failed' });
    expect(readProjectDraft(dropping, KEY)).toBeNull();
    // The record stays, so the same attempt can be resolved once the cause is gone.
    expect(readCreationReturnRecord(dropping, STATE, NOW)).toEqual(record());

    const throwing = memoryStorage({
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    throwing.map.set(creationReturnKey(STATE), JSON.stringify(record()));
    expect(continueCreationReturn(throwing, returning)).toEqual({ kind: 'failed' });
    expect(restoreCreationDraft(throwing, record())).toBe(false);
  });

  it('keeps a newer draft already under the key and replaces an older one with the record draft', () => {
    const storage = memoryStorage();
    writeCreationReturnRecord(storage, record());
    const newer = draft({ savedAt: NOW + 60_000, values: { ...bareDraft().values, name: 'Typed after leaving' } });
    storage.setItem(KEY, JSON.stringify(newer));
    expect(restoreCreationDraft(storage, record())).toBe(true);
    expect(readProjectDraft(storage, KEY)).toEqual(newer);
    expect(continueCreationReturn(storage, returning)).toMatchObject({ kind: 'continue' });
    expect(readProjectDraft(storage, KEY)).toEqual(newer);

    const older = draft({ savedAt: NOW - 60_000, values: { ...bareDraft().values, name: 'Before leaving' } });
    storage.setItem(KEY, JSON.stringify(older));
    expect(restoreCreationDraft(storage, record())).toBe(true);
    expect(readProjectDraft(storage, KEY)).toEqual(draft());

    // Equal time is not older: the draft under the key is left untouched.
    const same = draft({ values: { ...bareDraft().values, name: 'Same moment' } });
    storage.setItem(KEY, JSON.stringify(same));
    expect(restoreCreationDraft(storage, record())).toBe(true);
    expect(readProjectDraft(storage, KEY)).toEqual(same);
  });

  it('carries no token, code or secret in what is stored', () => {
    const storage = memoryStorage();
    persistCreationContinuation(storage, { state: STATE, actorId: ACTOR, draft: bareDraft(), now: NOW, serverExpiresAt: NOW + 600_000 });
    expect(JSON.stringify([...storage.map.values()])).not.toMatch(/token|code=|secret|ghu_/i);
  });
});
