'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  ChannelHistoryMessage,
  MessageThreadPage,
  MessageThreadQuery,
} from '@multiplayer/server';
import type { ReactionPreset, SetMessageReactionAction } from '../../lib/message-reactions';
import {
  publishThreadSummary,
  type MessageThreadScope,
  type PostThreadReplyAction,
  type ReadMessageThreadAction,
  type SetThreadSubscriptionAction,
  type ThreadResult,
} from '../../lib/message-threads';
import type { ComposerState } from '../../lib/conversation-form';
import { Avatar } from './Avatar';
import { Composer } from './Composer';
import { Empty } from './Empty';
import { MessageReactions } from './MessageReactions';
import { MessageBody } from './MessageBody';
import { MessageTime } from './MessageTime';
import { Tag } from './Tag';
import { humanize, plural } from './labels';
import styles from './ThreadedConversation.module.css';

type Mode = 'older' | 'newer' | 'latest';
type Notice = { message: string; reload: boolean; retry: Mode | 'subscription' };

export function ThreadedConversation({
  initialPage,
  scope,
  readAction,
  replyAction,
  subscriptionAction,
  reactionAction,
  reactionPresets,
  readOnlyNotice,
  focusReplyId,
}: {
  initialPage: MessageThreadPage;
  scope: MessageThreadScope;
  readAction: ReadMessageThreadAction;
  replyAction: PostThreadReplyAction;
  subscriptionAction: SetThreadSubscriptionAction;
  reactionAction: SetMessageReactionAction;
  reactionPresets: readonly ReactionPreset[];
  readOnlyNotice: ReactNode;
  focusReplyId?: string | undefined;
}) {
  const router = useRouter();
  const [page, setPage] = useState(initialPage);
  const [pending, setPending] = useState<Mode | 'subscription' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [live, setLive] = useState('');
  const [ready, setReady] = useState(false);
  const pageRef = useRef(page);
  pageRef.current = page;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const scopeKey = JSON.stringify(scope);
  const keyRef = useRef(scopeKey);
  keyRef.current = scopeKey;
  const mounted = useRef(false);
  const request = useRef(0);
  const busy = useRef(false);
  const subscriptionIntent = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousInitial = useRef(initialPage);
  const focusedReply = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    setReady(true);
    return () => {
      mounted.current = false;
      request.current += 1;
    };
  }, []);
  useEffect(() => {
    if (previousInitial.current === initialPage) return;
    previousInitial.current = initialPage;
    // A new location supersedes the old page request. Its late response must
    // not replace this location's replies or leave its controls permanently busy.
    request.current += 1;
    busy.current = false;
    setPending(null);
    setNotice(null);
    focusedReply.current = null;
    setPage(initialPage);
  }, [initialPage]);
  useEffect(() => {
    if (!focusReplyId) {
      focusedReply.current = null;
      return;
    }
    if (focusedReply.current === focusReplyId) return;
    const el = contentRef.current?.querySelector<HTMLElement>(
      `#message-${CSS.escape(focusReplyId)}`,
    );
    if (!el) return; // The incoming location's page may not have committed yet.
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
    focusedReply.current = focusReplyId;
  }, [focusReplyId, page]);

  const read = useCallback(
    async (mode: Mode) => {
      if (busy.current) return;
      const before = pageRef.current;
      const query: MessageThreadQuery =
        mode === 'older' && before.olderCursor
          ? { before: before.olderCursor }
          : mode === 'newer' && before.newerCursor
            ? { after: before.newerCursor }
            : {};
      if ((mode === 'older' && !before.olderCursor) || (mode === 'newer' && !before.newerCursor))
        return;
      const token = ++request.current,
        key = keyRef.current;
      busy.current = true;
      setPending(mode);
      setNotice(null);
      let result: ThreadResult<MessageThreadPage>;
      try {
        result = await readAction(scopeRef.current, query);
      } catch {
        result = {
          status: 'error',
          message: 'The connection failed. The replies shown are unchanged.',
          reload: false,
        };
      }
      if (!mounted.current || token !== request.current || key !== keyRef.current) return;
      busy.current = false;
      setPending(null);
      if (result.status === 'error') {
        setNotice({ ...result, retry: mode });
        return;
      }
      setPage(result.value);
      publishThreadSummary(scopeRef.current, result.value.summary);
      setLive(`${plural(result.value.replies.length, 'reply', 'replies')} loaded.`);
    },
    [readAction],
  );

  const subscribe = async (active: boolean) => {
    if (busy.current) return;
    const token = ++request.current,
      key = keyRef.current;
    subscriptionIntent.current = active;
    busy.current = true;
    setPending('subscription');
    setNotice(null);
    let result;
    try {
      result = await subscriptionAction(scopeRef.current, active);
    } catch {
      result = {
        status: 'error' as const,
        message:
          'The connection failed before your subscription was confirmed. Retry to confirm it.',
        reload: false,
      };
    }
    if (!mounted.current || token !== request.current || key !== keyRef.current) return;
    busy.current = false;
    setPending(null);
    if (result.status === 'error') {
      setNotice({ ...result, retry: 'subscription' });
      return;
    }
    setPage((value) => ({ ...value, summary: result.value }));
    publishThreadSummary(scopeRef.current, result.value);
    setLive(
      active
        ? 'Subscribed. New replies from others will appear in Inbox.'
        : 'Unsubscribed. New replies will no longer notify you.',
    );
  };

  const send = useCallback(
    async (_previous: ComposerState, data: FormData): Promise<ComposerState> => {
      const key = keyRef.current;
      const result = await replyAction(scopeRef.current, data);
      if (result.status === 'saved' && mounted.current && key === keyRef.current) {
        // A saved reply is confirmed even if the subsequent read fails.
        // Wait for an existing read/subscription request before the explicit Latest recovery.
        if (!busy.current) void read('latest');
        else setLive('Reply posted. Choose Latest to see it.');
      }
      return result;
    },
    [replyAction, read],
  );

  const reactionScope = {
    slug: scope.slug,
    channelId: page.channel.id,
    expectedActorId: scope.expectedActorId,
  };
  const message = (row: ChannelHistoryMessage) => {
    const reactions = page.reactionStates.find((value) => value.messageId === row.id);
    return (
      <div className="td-msg">
        <Avatar name={row.authorDisplayName} />
        <div className="min-w-0">
          <div className="td-msg-head">
            <span className="td-msg-author">{row.authorDisplayName}</span>
            {row.authorType !== 'HUMAN' ? <Tag tone="muted">{humanize(row.authorType)}</Tag> : null}
            <MessageTime at={row.createdAt} />
          </div>
          <p className="td-msg-body"><MessageBody body={row.body} mentions={row.mentions} /></p>
          {reactions ? (
            <MessageReactions
              key={`${scopeKey}:${row.id}`}
              initialState={reactions}
              scope={reactionScope}
              presets={reactionPresets}
              canReact={page.canReact}
              authorName={row.authorDisplayName}
              action={reactionAction}
            />
          ) : null}
        </div>
      </div>
    );
  };

  const navButton = (mode: Mode, label: string) => (
    <button
      type="button"
      className="td-btn td-btn-sm"
      disabled={!ready}
      aria-disabled={pending !== null || undefined}
      onClick={() => void read(mode)}
    >
      {pending === mode ? 'Loading…' : label}
    </button>
  );
  return (
    <>
      <div ref={contentRef} className="td-content">
        <div className={styles.heading}>
          <div>
            <h1>Thread</h1>
            <p>
              In{' '}
              <Link href={`/p/${scope.slug}/channels/${page.channel.id}`}>
                #{page.channel.name}
              </Link>
            </p>
          </div>
          {page.canSubscribe ? (
            <button
              type="button"
              className="td-btn td-btn-sm"
              disabled={!ready}
              aria-pressed={page.summary.viewerSubscribed}
              aria-disabled={pending !== null || undefined}
              onClick={() => void subscribe(!page.summary.viewerSubscribed)}
            >
              {pending === 'subscription'
                ? 'Saving…'
                : page.summary.viewerSubscribed
                  ? 'Unsubscribe'
                  : 'Subscribe'}
            </button>
          ) : null}
        </div>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {live}
        </p>
        {page.canSubscribe ? (
          <p className={`${styles.help} mb-4`}>
            {page.summary.viewerSubscribed
              ? 'Replies from others notify you in Inbox.'
              : 'Subscribe to receive new replies in Inbox.'}
          </p>
        ) : null}
        {notice ? (
          <div className={`td-notice ${styles.notice}`} data-tone="danger" role="alert">
            <p>{notice.message}</p>
            <div className={styles.nav}>
              {notice.reload ? (
                <button type="button" className="td-btn td-btn-sm" onClick={() => router.refresh()}>
                  Reload thread
                </button>
              ) : (
                <button
                  type="button"
                  className="td-btn td-btn-sm"
                  aria-disabled={pending !== null || undefined}
                  onClick={() =>
                    notice.retry === 'subscription'
                      ? void subscribe(subscriptionIntent.current)
                      : void read(notice.retry)
                  }
                >
                  Retry
                </button>
              )}
              {notice.retry !== 'subscription' ? navButton('latest', 'Latest') : null}
            </div>
          </div>
        ) : null}
        <section className={styles.root} aria-label="Original message">
          <p className={styles.rootLabel}>Original message</p>
          {message(page.root)}
        </section>
        <div className={styles.replyHeading}>
          <h2>{plural(page.summary.replyCount, 'reply', 'replies')}</h2>
          {page.summary.lastReplyAt !== null ? (
            <span className="td-msg-note">
              Last reply <MessageTime at={page.summary.lastReplyAt} />
            </span>
          ) : null}
        </div>
        {page.hasOlder ? (
          <div className={styles.nav}>{navButton('older', 'Older replies')}</div>
        ) : null}
        {page.replies.length ? (
          <ol className={styles.replies} aria-label="Thread replies">
            {page.replies.map((reply) => (
              <li id={`message-${reply.id}`} key={reply.id} tabIndex={-1}>
                {message(reply)}
              </li>
            ))}
          </ol>
        ) : (
          <Empty
            align="start"
            title="No replies yet."
            body={
              page.canReply
                ? 'Continue this conversation below.'
                : 'Members can reply to this message.'
            }
          />
        )}
        <div className={styles.nav}>
          {page.hasNewer ? navButton('newer', 'Newer replies') : null}
          {navButton('latest', 'Latest')}
        </div>
        <noscript>
          <p className={styles.help}>
            Enable JavaScript to reply, subscribe, react or load more replies.
          </p>
        </noscript>
      </div>
      {page.canReply && scope.expectedActorId ? (
        <Composer
          key={`${scope.expectedActorId}:${scope.threadId}`}
          actorId={scope.expectedActorId}
          action={send}
          channelId={page.channel.id}
          channelName={page.channel.name}
          threadId={scope.threadId}
          slug={scope.slug}
        />
      ) : (
        <div className="td-composer">
          <div className="td-notice">{readOnlyNotice}</div>
        </div>
      )}
    </>
  );
}
