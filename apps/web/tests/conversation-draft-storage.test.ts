import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const key = 'tanduna:conversation-drafts:v1';
const channel = '/p/demo/channels/chn_one';
const thread = '/p/demo/threads/msg_root';
const original = { body: '🙂  first\r\n\n  second\tline  ', nonce: ' retained-exact-nonce ' };

function fixtureStorage() {
  const rows = new Map<string, string>();
  const blocked = { read: false, write: false, remove: false, quota: false };
  const target = {
    get length() {
      return rows.size;
    },
    key: (index: number) => [...rows.keys()][index] ?? null,
    getItem: vi.fn((name: string) => {
      if (blocked.read) throw new Error('Storage read denied');
      return rows.get(name) ?? null;
    }),
    setItem: vi.fn((name: string, value: string) => {
      if (blocked.write || blocked.quota)
        throw new Error(blocked.quota ? 'QuotaExceededError' : 'Storage write denied');
      rows.set(name, value);
    }),
    removeItem: vi.fn((name: string) => {
      if (blocked.remove) throw new Error('Storage removal denied');
      rows.delete(name);
    }),
    clear: vi.fn(() => {
      throw new Error('Other features must not be cleared');
    }),
  } satisfies Storage;
  return { target, rows, blocked };
}

async function fresh() {
  vi.resetModules();
  return import('../lib/conversation-draft');
}

describe('tab-lifetime conversation drafts', () => {
  let storage: ReturnType<typeof fixtureStorage>;
  beforeEach(() => {
    storage = fixtureStorage();
    vi.stubGlobal('window', { sessionStorage: storage.target });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('survives module reconstruction with exact multiline body, nonce and destination separation', async () => {
    const first = await fresh();
    expect(first.keepConversationDraft('alice', channel, original)).toBe('stored');
    const reply = { body: 'Reply\n  kept', nonce: 'reply-attempt' };
    first.keepConversationDraft('alice', thread, reply);
    const again = await fresh();
    expect(again.readConversationDraft('alice', channel)).toEqual(original);
    expect(again.readConversationDraft('alice', thread)).toEqual(reply);
    expect(again.readConversationDraft('alice', '/p/other/channels/chn_one')).toBeNull();
    const copy = again.readConversationDraft('alice', channel)!;
    copy.body = 'Caller edit';
    expect(again.readConversationDraft('alice', channel)).toEqual(original);
  });

  it('never reads browser storage during import', async () => {
    await fresh();
    expect(storage.target.getItem).not.toHaveBeenCalled();
    expect(storage.target.setItem).not.toHaveBeenCalled();
  });

  it('clears the previous actor on observation and cannot recover it by switching back after reload', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    const next = await fresh();
    expect(next.readConversationDraft('bob', channel)).toBeNull();
    next.keepConversationDraft('bob', channel, { body: 'Bob only', nonce: 'bob-attempt' });
    expect((await fresh()).readConversationDraft('alice', channel)).toBeNull();
    expect((await fresh()).readConversationDraft('bob', channel)).toBeNull();
  });

  it('evicts only the oldest destination at the existing twenty-entry bound and never truncates text', async () => {
    const first = await fresh();
    const long = '🙂\n  full text  '.repeat(3000);
    for (let index = 0; index < 20; index++)
      first.keepConversationDraft('alice', `destination-${index}`, {
        body: index === 0 ? long : `${index}`,
        nonce: `${index}`,
      });
    first.keepConversationDraft('alice', 'destination-0', { body: long, nonce: 'newest' });
    first.keepConversationDraft('alice', 'destination-20', {
      body: 'Newest destination',
      nonce: '20',
    });
    const next = await fresh();
    expect(next.readConversationDraft('alice', 'destination-0')).toEqual({
      body: long,
      nonce: 'newest',
    });
    expect(next.readConversationDraft('alice', 'destination-1')).toBeNull();
    expect(next.readConversationDraft('alice', 'destination-20')?.body).toBe('Newest destination');
    expect(JSON.parse(storage.rows.get(key)!).entries).toHaveLength(20);
  });

  it('persists an explicitly empty draft without resurrecting old text on reconstruction', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    first.keepConversationDraft('alice', channel, { body: '', nonce: original.nonce });
    expect((await fresh()).readConversationDraft('alice', channel)).toEqual({
      body: '',
      nonce: original.nonce,
    });
  });

  it('clears only a confirmed matching body, preserving other destinations and a new nonce across reconstruction', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, {
      body: '  first\nsecond\n',
      nonce: 'send-once',
    });
    first.keepConversationDraft('alice', thread, original);
    const result = first.confirmConversationDraft(
      'alice',
      channel,
      'send-once',
      '  first\r\nsecond\r\n',
      first.conversationDraftGeneration(),
    );
    expect(result).toMatchObject({ cleared: true, persistence: 'stored', draft: { body: '' } });
    expect(result!.draft.nonce).not.toBe('send-once');
    const next = await fresh();
    expect(next.readConversationDraft('alice', channel)).toEqual(result!.draft);
    expect(next.readConversationDraft('alice', thread)).toEqual(original);
  });

  it('keeps later edits with a fresh nonce after an older-body confirmation, including across reload', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', thread, original);
    const edited = original.body + '\nLater edits  ';
    first.keepConversationDraft('alice', thread, { body: edited, nonce: original.nonce });
    const result = first.confirmConversationDraft(
      'alice',
      thread,
      original.nonce,
      original.body,
      first.conversationDraftGeneration(),
    );
    expect(result).toMatchObject({
      cleared: false,
      persistence: 'stored',
      draft: { body: edited },
    });
    expect(result!.draft.nonce).not.toBe(original.nonce);
    expect(
      first.confirmConversationDraft(
        'alice',
        thread,
        original.nonce,
        original.body,
        first.conversationDraftGeneration(),
      ),
    ).toBeNull();
    expect((await fresh()).readConversationDraft('alice', thread)).toEqual(result!.draft);
  });

  it('ignores an old nonce, another destination, old account generation and completion after sign-out', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    const oldGeneration = first.conversationDraftGeneration();
    expect(
      first.confirmConversationDraft('alice', channel, 'wrong-nonce', original.body, oldGeneration),
    ).toBeNull();
    expect(
      first.confirmConversationDraft('alice', thread, original.nonce, original.body, oldGeneration),
    ).toBeNull();
    first.clearConversationDrafts();
    expect(first.keepConversationDraft('alice', channel, original, oldGeneration)).toBe('stale');
    expect(
      first.confirmConversationDraft(
        'alice',
        channel,
        original.nonce,
        original.body,
        oldGeneration,
      ),
    ).toBeNull();
    first.keepConversationDraft('bob', channel, { body: 'Bob', nonce: 'bob' });
    const before = storage.rows.get(key);
    expect(first.keepConversationDraft('alice', channel, original, oldGeneration)).toBe('stale');
    expect(first.clearConversationDrafts(oldGeneration)).toBe('stale');
    expect(storage.rows.get(key)).toBe(before);
  });

  it('keeps current text in memory when sessionStorage access itself is denied', async () => {
    vi.stubGlobal(
      'window',
      Object.defineProperty({}, 'sessionStorage', {
        get() {
          throw new Error('Denied');
        },
      }),
    );
    const first = await fresh();
    expect(first.readConversationDraft('alice', channel)).toBeNull();
    expect(first.keepConversationDraft('alice', channel, original)).toBe('memory');
    expect(first.readConversationDraft('alice', channel)).toEqual(original);
    expect(first.clearConversationDrafts()).toBe('memory');
    expect(first.readConversationDraft('alice', channel)).toBeNull();
  });

  it('falls back on denied reads and invalidates stale persisted text once the user edits or clears', async () => {
    (await fresh()).keepConversationDraft('alice', channel, original);
    storage.blocked.read = true;
    const first = await fresh();
    expect(first.readConversationDraft('alice', channel)).toBeNull();
    expect(
      first.keepConversationDraft('alice', channel, { body: 'Editable', nonce: 'current' }),
    ).toBe('memory');
    expect(first.readConversationDraft('alice', channel)?.body).toBe('Editable');
    expect(
      first.confirmConversationDraft(
        'alice',
        channel,
        'current',
        'Editable',
        first.conversationDraftGeneration(),
      ),
    ).toMatchObject({ cleared: true, persistence: 'memory' });
    storage.blocked.read = false;
    expect((await fresh()).readConversationDraft('alice', channel)).toBeNull();
  });

  it.each(['write', 'quota'] as const)(
    'keeps edits in memory and removes stale durable copies after %s failure',
    async (failure) => {
      const first = await fresh();
      first.keepConversationDraft('alice', channel, original);
      storage.blocked[failure] = true;
      const edited = { body: original.body + 'latest', nonce: original.nonce };
      expect(first.keepConversationDraft('alice', channel, edited)).toBe('memory');
      expect(first.readConversationDraft('alice', channel)).toEqual(edited);
      expect(storage.rows.has(key)).toBe(false);
      storage.blocked[failure] = false;
      expect(first.keepConversationDraft('alice', channel, edited)).toBe('stored');
      expect((await fresh()).readConversationDraft('alice', channel)).toEqual(edited);
    },
  );

  it('uses an empty tombstone when remove is denied, preserving unrelated storage', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    storage.rows.set('another-feature', 'untouched');
    storage.blocked.remove = true;
    expect(first.clearConversationDrafts()).toBe('stored');
    expect(JSON.parse(storage.rows.get(key)!)).toEqual({ actorId: null, entries: [] });
    storage.blocked.remove = false;
    expect((await fresh()).readConversationDraft('alice', channel)).toBeNull();
    expect(storage.rows.get('another-feature')).toBe('untouched');
    expect(storage.target.clear).not.toHaveBeenCalled();
  });

  it('uses a small tombstone if quota rejects the new snapshot and removal is also denied', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    storage.blocked.remove = true;
    storage.target.setItem.mockImplementation((name, value) => {
      if (value.length > 40) throw new Error('Quota exceeded');
      storage.rows.set(name, value);
    });
    expect(
      first.keepConversationDraft('alice', channel, { ...original, body: original.body + ' more' }),
    ).toBe('memory');
    expect(JSON.parse(storage.rows.get(key)!)).toEqual({ actorId: null, entries: [] });
    storage.target.setItem.mockImplementation((name, value) => {
      storage.rows.set(name, value);
    });
    storage.blocked.remove = false;
    expect((await fresh()).readConversationDraft('alice', channel)).toBeNull();
  });

  it('does not claim durable erasure if both remove and overwrite are denied', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    const before = storage.rows.get(key);
    storage.blocked.remove = true;
    storage.blocked.write = true;
    expect(first.clearConversationDrafts()).toBe('memory');
    expect(storage.rows.get(key)).toBe(before);
    expect(first.readConversationDraft('alice', channel)).toBeNull();
    storage.blocked.remove = false;
    storage.blocked.write = false;
    // Browser denial is a real limit: a fresh process can still see bytes it refused to erase.
    expect((await fresh()).readConversationDraft('alice', channel)).toEqual(original);
  });

  it('does not resurrect confirmed sent text when an empty write fails but removal succeeds', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, original);
    storage.blocked.write = true;
    const saved = first.confirmConversationDraft(
      'alice',
      channel,
      original.nonce,
      original.body,
      first.conversationDraftGeneration(),
    );
    expect(saved).toMatchObject({ cleared: true, persistence: 'memory', draft: { body: '' } });
    storage.blocked.write = false;
    expect((await fresh()).readConversationDraft('alice', channel)).toBeNull();
  });

  it.each([
    '{broken',
    'null',
    '[]',
    '{}',
    JSON.stringify({ actorId: 'alice', entries: [[channel, { body: 4, nonce: 'n' }]] }),
    JSON.stringify({ actorId: 'alice', entries: [[channel, { body: 'Text', nonce: '' }]] }),
    JSON.stringify({ actorId: null, entries: [[channel, original]] }),
    JSON.stringify({
      actorId: 'alice',
      entries: [
        [channel, original],
        [channel, original],
      ],
    }),
    JSON.stringify({
      actorId: 'alice',
      entries: Array.from({ length: 21 }, (_, index) => [`${index}`, original]),
    }),
    JSON.stringify({
      actorId: 'alice',
      entries: [[channel, { ...original, file: { bytes: [1, 2] } }]],
    }),
    JSON.stringify({ actorId: 'alice', entries: [[channel, original]], token: 'unexpected field' }),
  ])(
    'rejects corrupt or unsupported snapshots without trusting fields or throwing',
    async (raw) => {
      storage.rows.set(key, raw);
      const first = await fresh();
      expect(first.readConversationDraft('alice', channel)).toBeNull();
      expect(first.keepConversationDraft('alice', channel, original)).toBe('stored');
      expect((await fresh()).readConversationDraft('alice', channel)).toEqual(original);
    },
  );

  it('serializes only text, nonce and scope rather than unrelated properties', async () => {
    const first = await fresh();
    first.keepConversationDraft('alice', channel, {
      ...original,
      file: { name: 'upload' },
      token: 'must not serialize',
    } as typeof original);
    const saved = JSON.parse(storage.rows.get(key)!);
    expect(saved).toEqual({ actorId: 'alice', entries: [[channel, original]] });
    expect(storage.rows.get(key)).not.toContain('must not serialize');
  });

  it('clears only after confirmed sign-out, preserving failed or lost-response drafts', async () => {
    const first = await fresh();
    const { requestAccountSignOut } = await import('../components/tanduna/AccountAction');
    first.keepConversationDraft('alice', channel, original);
    storage.rows.set('another-feature', 'untouched');
    const before = storage.rows.get(key);
    for (const response of [
      Response.json({}, { status: 503 }),
      Response.json({ status: 'pending' }),
      Response.json({ status: 'signed_out', redirectTo: '/other' }),
    ]) {
      await expect(
        requestAccountSignOut(vi.fn<typeof fetch>().mockResolvedValue(response)),
      ).rejects.toThrow();
      expect(storage.rows.get(key)).toBe(before);
    }
    await expect(
      requestAccountSignOut(vi.fn<typeof fetch>().mockRejectedValue(new Error('Lost response'))),
    ).rejects.toThrow('Lost response');
    expect(storage.rows.get(key)).toBe(before);
    await requestAccountSignOut(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json({ status: 'signed_out', redirectTo: '/auth/sign-in?notice=signed-out' }),
        ),
    );
    expect(storage.rows.has(key)).toBe(false);
    expect(storage.rows.get('another-feature')).toBe('untouched');
    expect((await fresh()).readConversationDraft('alice', channel)).toBeNull();
  });

  it('does not clear a newly observed actor when an old sign-out response arrives', async () => {
    const first = await fresh();
    const { requestAccountSignOut } = await import('../components/tanduna/AccountAction');
    first.keepConversationDraft('alice', channel, original);
    let finish!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const pending = requestAccountSignOut(vi.fn<typeof fetch>().mockReturnValue(response));
    first.keepConversationDraft('bob', channel, { body: 'New actor', nonce: 'bob' });
    finish(Response.json({ status: 'signed_out', redirectTo: '/auth/sign-in?notice=signed-out' }));
    await pending;
    expect(first.readConversationDraft('bob', channel)).toEqual({
      body: 'New actor',
      nonce: 'bob',
    });
  });
});
