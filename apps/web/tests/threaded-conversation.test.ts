import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { MESSAGE_REACTION_PRESETS, seedApp, type MessageThreadPage } from '@multiplayer/server';
import { ThreadedConversation } from '../components/tanduna/ThreadedConversation';
import ThreadPage from '../app/p/[projectSlug]/threads/[threadId]/page';

const fake = vi.hoisted(() => ({
  actor: null as { id: string; usernameClaimedAt: number | null } | null,
  app: { readMessageThread: vi.fn() },
  read: vi.fn(),
  post: vi.fn(),
  subscribe: vi.fn(),
  react: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ currentActor: async () => fake.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fake.app, saveApp: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), back: vi.fn() }),
  notFound: () => {
    throw Object.assign(new Error('Not found'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  },
  redirect: () => {
    throw new Error('unexpected redirect');
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

async function fixture(): Promise<MessageThreadPage> {
  const app = await seedApp();
  const project = await app.getPublicProject('neon-colony', null);
  const message = {
    id: 'msg_root',
    body: 'Original context\n  remains visible.',
    createdAt: 1700000000000,
    authorType: 'HUMAN',
    authorDisplayName: 'Thread author',
    arrivalPosition: 1,
  };
  return {
    project,
    channel: { id: 'chn_thread', name: 'general' },
    viewerMembershipRole: 'MEMBER',
    root: message,
    replies: [{ ...message, id: 'msg_reply', body: 'A saved reply', arrivalPosition: 2 }],
    summary: {
      rootMessageId: message.id,
      replyCount: 26,
      lastReplyAt: message.createdAt,
      viewerSubscribed: false,
    },
    canReply: true,
    canReact: true,
    canSubscribe: true,
    reactionStates: ['msg_root', 'msg_reply'].map((messageId) => ({
      messageId,
      version: 0,
      reactions: [],
    })),
    arrivalCeiling: 27,
    hasOlder: true,
    olderCursor: 'thread-older',
    hasNewer: false,
    newerCursor: null,
  };
}

function render(page: MessageThreadPage, actor: string | null = 'alice') {
  return renderToStaticMarkup(
    createElement(ThreadedConversation, {
      initialPage: page,
      scope: { slug: page.project.slug, threadId: page.root.id, expectedActorId: actor },
      readAction: fake.read,
      replyAction: fake.post,
      subscriptionAction: fake.subscribe,
      reactionAction: fake.react,
      reactionPresets: MESSAGE_REACTION_PRESETS,
      readOnlyNotice: createElement('p', null, 'Join to reply.'),
    }),
  );
}

describe('thread context and route rendering', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    vi.clearAllMocks();
    fake.actor = { id: 'alice', usernameClaimedAt: 1 };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps original context, total reply count and bounded pagination separate', async () => {
    const html = render(await fixture());
    expect(html).toContain('Original context\n  remains visible.');
    expect(html).toContain('26 replies');
    expect(html).toContain('A saved reply');
    expect(html).toContain('Older replies');
    expect(html).toContain('Subscribe');
    expect(html).toContain('id="thread-composer-msg_root"');
    expect(html).toContain('maxLength="10000"');
    expect(html).not.toContain('26 replys');
    expect(fake.read).not.toHaveBeenCalled();
    expect(fake.subscribe).not.toHaveBeenCalled();
  });

  it('keeps the root when there are no replies and explains the empty state', async () => {
    const page = await fixture();
    page.replies = [];
    page.summary = { ...page.summary, replyCount: 0, lastReplyAt: null };
    page.hasOlder = false;
    page.olderCursor = null;
    const html = render(page);
    expect(html).toContain('Original context');
    expect(html).toContain('No replies yet.');
    expect(html).toContain('0 replies');
    expect(html).not.toContain('Older replies');
  });

  it('lets a read-only member subscribe without presenting reply controls', async () => {
    const page = await fixture();
    page.canReply = false;
    page.canReact = false;
    page.viewerMembershipRole = 'OBSERVER';
    page.summary.viewerSubscribed = true;
    const html = render(page);
    expect(html).toContain('Unsubscribe');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('aria-label="Add reaction"');
    expect(html).toContain('Replies from others notify you in Inbox.');
  });

  it('keeps public anonymous reads free of personal mutation controls', async () => {
    const page = await fixture();
    page.canReply = false;
    page.canReact = false;
    page.canSubscribe = false;
    page.viewerMembershipRole = null;
    const html = render(page, null);
    expect(html).toContain('Original context');
    expect(html).not.toContain('>Subscribe<');
    expect(html).not.toContain('<textarea');
    expect(html).toContain('Join to reply.');
  });

  it('allows reactions for an unclaimed member while replies remain unavailable', async () => {
    const page = await fixture();
    page.canReply = false;
    page.canReact = true;
    fake.actor = { id: 'alice', usernameClaimedAt: null };
    const html = render(page);
    expect(html).not.toContain('<textarea');
    expect(html.match(/aria-label="Add reaction"/g)).toHaveLength(2);
    expect(html).toContain('>Subscribe<');
  });

  it('passes a notification reply location to the scoped authoritative query', async () => {
    fake.app.readMessageThread.mockResolvedValue(await fixture());
    const result = await ThreadPage({
      params: Promise.resolve({ projectSlug: 'neon-colony', threadId: 'msg_root' }),
      searchParams: Promise.resolve({ reply: 'msg_old' }),
    });
    expect(fake.app.readMessageThread).toHaveBeenCalledExactlyOnceWith(
      'neon-colony',
      'msg_root',
      'alice',
      { focus: 'msg_old' },
    );
    expect(result.props.focusReplyId).toBe('msg_old');
  });

  it.each([['msg_one', 'msg_two'], '../msg_other', ''])(
    'rejects an ambiguous or malformed reply location before reading (%j)',
    async (reply) => {
      await expect(
        ThreadPage({
          params: Promise.resolve({ projectSlug: 'neon-colony', threadId: 'msg_root' }),
          searchParams: Promise.resolve({ reply }),
        }),
      ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
      expect(fake.app.readMessageThread).not.toHaveBeenCalled();
    },
  );

  it.each(['NOT_FOUND', 'PRIVATE_PROJECT', 'FORBIDDEN', 'INVALID_INPUT'] as const)(
    'collapses a %s thread or focus to an unavailable page',
    async (code) => {
      fake.app.readMessageThread.mockRejectedValue(new DomainError(code, 'private details'));
      await expect(
        ThreadPage({
          params: Promise.resolve({ projectSlug: 'neon-colony', threadId: 'msg_root' }),
        }),
      ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    },
  );
});
