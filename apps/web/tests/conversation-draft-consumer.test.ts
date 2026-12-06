import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../components/tanduna/Composer';
import { AccountAction } from '../components/tanduna/AccountAction';
import {
  clearConversationDrafts,
  keepConversationDraft,
  readConversationDraft,
} from '../lib/conversation-draft';

const effects = vi.hoisted(() => [] as Array<() => void>);
vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  // Collect callbacks to distinguish the server render from the later client effect.
  // Real browser mount/reload behavior is a separate runtime gate.
  useEffect: (effect: () => void) => {
    effects.push(effect);
  },
}));

const key = 'tanduna:conversation-drafts:v1';
const destination = '/p/demo/channels/channel';
const props = {
  actorId: 'alice',
  slug: 'demo',
  channelId: 'channel',
  channelName: 'general',
  action: async () => ({ status: 'idle' as const }),
};
type TextareaProbe = {
  ref: { current: HTMLTextAreaElement | null };
  onChange: (event: { target: { value: string } }) => void;
};

describe('draft consumer scope and render boundaries', () => {
  let textarea: TextareaProbe | undefined;
  let rows: Map<string, string>;
  let storage: {
    getItem: ReturnType<typeof vi.fn>;
    setItem: ReturnType<typeof vi.fn>;
    removeItem: ReturnType<typeof vi.fn>;
  };
  beforeEach(() => {
    rows = new Map();
    storage = {
      getItem: vi.fn((name: string) => rows.get(name) ?? null),
      setItem: vi.fn((name: string, value: string) => {
        rows.set(name, value);
      }),
      removeItem: vi.fn((name: string) => {
        rows.delete(name);
      }),
    };
    textarea = undefined;
    vi.stubGlobal('React', {
      ...React,
      createElement: (...args: Parameters<typeof createElement>) => {
        if (args[0] === 'textarea') textarea = args[1] as unknown as TextareaProbe;
        return createElement(...args);
      },
    });
    vi.stubGlobal('window', { sessionStorage: storage });
    clearConversationDrafts();
    vi.clearAllMocks();
    effects.length = 0;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not read or emit a stored private body during either channel or reply server rendering', () => {
    rows.set(
      key,
      JSON.stringify({
        actorId: 'alice',
        entries: [[destination, { body: 'Private saved body', nonce: 'private-nonce' }]],
      }),
    );
    for (const variant of [props, { ...props, threadId: 'root' }]) {
      const html = renderToStaticMarkup(createElement(Composer, variant));
      expect(html).toContain('name="nonce" value=""');
      expect(html).not.toContain('Private saved body');
      expect(html).not.toContain('private-nonce');
      expect(html).toContain('Enter adds a line.');
    }
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('remounts local composer state when the actor or exact destination changes', () => {
    const keys = [
      props,
      { ...props, actorId: 'bob' },
      { ...props, channelId: 'other' },
      { ...props, threadId: 'root' },
      { ...props, slug: 'other' },
    ].map((value) => Composer(value).key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(Composer({ ...props }).key).toBe(keys[0]);
  });

  for (const threadId of [undefined, 'root']) {
    for (const saved of [false, true]) {
      it(`preserves the live ${threadId ? 'reply' : 'channel'} textarea before the initialization effect with ${saved ? 'a saved' : 'no saved'} draft`, () => {
        const target = threadId ? '/p/demo/threads/root' : destination;
        if (saved)
          keepConversationDraft('alice', target, { body: 'Older draft', nonce: 'original-attempt' });
        const html = renderToStaticMarkup(createElement(Composer, { ...props, threadId }));
        expect(html).toContain('name="nonce" value=""');
        expect(textarea).toBeDefined();
        expect(textarea!.ref.current).toBeNull();
        const body = '  Typed before the JavaScript loaded 🦉\n  next line  ';
        // Attach a value-bearing stand-in to the exact textarea ref captured from
        // the rendered element, then run the production effect. This probes the
        // consumer, not browser hydration; held-JavaScript runtime proof is separate.
        textarea!.ref.current = { value: body } as HTMLTextAreaElement;
        for (const effect of effects) effect();
        const restored = readConversationDraft('alice', target);
        expect(restored?.body).toBe(body);
        if (saved) expect(restored?.nonce).toBe('original-attempt');
        else expect(restored?.nonce).toBeTruthy();
        const snapshot = JSON.parse(rows.get(key)!);
        expect(snapshot.entries).toEqual([[target, restored]]);
      });
    }
  }

  it('preserves whitespace-only live textarea text ahead of a cached body', () => {
    keepConversationDraft('alice', destination, { body: 'Older draft', nonce: 'original-attempt' });
    renderToStaticMarkup(createElement(Composer, props));
    textarea!.ref.current = { value: ' \n  ' } as HTMLTextAreaElement;
    for (const effect of effects) effect();
    expect(readConversationDraft('alice', destination)).toEqual({
      body: ' \n  ',
      nonce: 'original-attempt',
    });
  });

  for (const nonce of ['bad nonce', 'x'.repeat(201)]) {
    it(`recovers reply text with an unusable ${nonce.length > 200 ? 'oversized' : 'malformed'} stored nonce`, () => {
      const target = '/p/demo/threads/root';
      const body = '  Recovered reply\n  exact text 🦉';
      keepConversationDraft('alice', target, { body, nonce });
      renderToStaticMarkup(createElement(Composer, { ...props, threadId: 'root' }));
      for (const effect of effects) effect();
      const recovered = readConversationDraft('alice', target)!;
      expect(recovered.body).toBe(body);
      expect(recovered.nonce).not.toBe(nonce);
      expect(recovered.nonce).toMatch(/^[A-Za-z0-9_-]{1,200}$/);
      expect(JSON.parse(rows.get(key)!).entries).toEqual([[target, recovered]]);
    });
  }

  for (const nonce of ['x'.repeat(200), '  valid-reply_nonce  ']) {
    it(`retains an accepted reply retry identity of length ${nonce.length}`, () => {
      const target = '/p/demo/threads/root';
      const draft = { body: 'Keep the accepted attempt', nonce };
      keepConversationDraft('alice', target, draft);
      renderToStaticMarkup(createElement(Composer, { ...props, threadId: 'root' }));
      for (const effect of effects) effect();
      expect(readConversationDraft('alice', target)).toEqual(draft);
    });
  }

  it('does not replace a broader channel nonce that its action may already have accepted', () => {
    const draft = { body: 'Keep the channel attempt', nonce: 'broader channel nonce' };
    keepConversationDraft('alice', destination, draft);
    renderToStaticMarkup(createElement(Composer, props));
    for (const effect of effects) effect();
    expect(readConversationDraft('alice', destination)).toEqual(draft);
  });

  it('honors an empty edit observed by React before its initialization effect', () => {
    keepConversationDraft('alice', destination, { body: 'Older draft', nonce: 'original-attempt' });
    renderToStaticMarkup(createElement(Composer, props));
    textarea!.ref.current = { value: 'Earlier live value' } as HTMLTextAreaElement;
    textarea!.onChange({ target: { value: '' } });
    for (const effect of effects) effect();
    expect(readConversationDraft('alice', destination)).toEqual({
      body: '',
      nonce: 'original-attempt',
    });
  });

  it('restores the cache when an empty live textarea has no React-observed input', () => {
    keepConversationDraft('alice', destination, { body: 'Older draft', nonce: 'original-attempt' });
    renderToStaticMarkup(createElement(Composer, props));
    // Empty untouched SSR markup and type-then-clear before JavaScript are
    // indistinguishable without earlier input observation.
    textarea!.ref.current = { value: '' } as HTMLTextAreaElement;
    for (const effect of effects) effect();
    expect(readConversationDraft('alice', destination)).toEqual({
      body: 'Older draft',
      nonce: 'original-attempt',
    });
  });

  it('clears only feature drafts after the anonymous account observation effect, never during SSR', () => {
    keepConversationDraft('alice', destination, { body: 'Private', nonce: 'attempt' });
    rows.set('another-feature', 'unchanged');
    const before = rows.get(key);
    renderToStaticMarkup(createElement(AccountAction, { signedIn: false }));
    expect(rows.get(key)).toBe(before);
    for (const effect of effects) effect();
    expect(rows.has(key)).toBe(false);
    expect(readConversationDraft('alice', destination)).toBeNull();
    expect(rows.get('another-feature')).toBe('unchanged');
  });

  it('preserves drafts when account chrome still observes the signed-in state', () => {
    keepConversationDraft('alice', destination, { body: 'Private', nonce: 'attempt' });
    const before = rows.get(key);
    renderToStaticMarkup(createElement(AccountAction, { signedIn: true }));
    for (const effect of effects) effect();
    expect(rows.get(key)).toBe(before);
    expect(readConversationDraft('alice', destination)?.body).toBe('Private');
  });
});
