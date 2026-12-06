'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { MessageReactionKey, MessageReactionState } from '@multiplayer/server';
import type { ChannelHistoryScope } from '../../lib/channel-history';
import {
  newerReactionState,
  provisionalReaction,
  MESSAGE_REACTION_EVENT,
  publishMessageReaction,
  type MessageReactionEvent,
  type MessageReactionResult,
  type ReactionIntent,
  type ReactionPreset,
  type SetMessageReactionAction,
} from '../../lib/message-reactions';
import { Icon } from './Icon';
import styles from './MessageReactions.module.css';

type Notice = { message: string; reload: boolean; intent: ReactionIntent };

export function MessageReactions({
  initialState,
  scope,
  presets,
  canReact,
  authorName,
  action,
}: {
  initialState: MessageReactionState;
  scope: ChannelHistoryScope;
  presets: readonly ReactionPreset[];
  canReact: boolean;
  authorName: string;
  action: SetMessageReactionAction;
}) {
  const [confirmed, setConfirmed] = useState(initialState);
  const [seenInitial, setSeenInitial] = useState(initialState);
  const [intent, setIntent] = useState<ReactionIntent | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ready, setReady] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  if (seenInitial !== initialState) {
    setSeenInitial(initialState);
    setConfirmed((current) => newerReactionState(current, initialState));
  }

  const mounted = useRef(false);
  const inFlight = useRef(false);
  const confirmedRef = useRef(confirmed);
  confirmedRef.current = confirmed;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const allowedRef = useRef(canReact);
  allowedRef.current = canReact;
  const identity = JSON.stringify([
    scope.expectedActorId,
    scope.slug,
    scope.channelId,
    initialState.messageId,
  ]);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const focusRescueRef = useRef<HTMLElement | null>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);

  useEffect(() => {
    mounted.current = true;
    setReady(true);
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<MessageReactionEvent>).detail;
      if (!detail?.scope || !detail.state) return;
      const incomingIdentity = JSON.stringify([
        detail.scope.expectedActorId,
        detail.scope.slug,
        detail.scope.channelId,
        detail.state.messageId,
      ]);
      if (incomingIdentity !== identityRef.current) return;
      setConfirmed((current) => newerReactionState(current, detail.state));
    };
    window.addEventListener(MESSAGE_REACTION_EVENT, receive);
    return () => {
      mounted.current = false;
      window.removeEventListener(MESSAGE_REACTION_EVENT, receive);
    };
  }, []);

  // Removing the focused last chip or a Retry control preserves a useful keyboard position.
  useLayoutEffect(() => {
    const previous = focusRescueRef.current;
    focusRescueRef.current = null;
    if (previous && !previous.isConnected && document.activeElement === document.body) {
      summaryRef.current?.focus({ preventScroll: true });
    }
  });

  const displayed = intent && canReact ? provisionalReaction(confirmed, intent) : confirmed;
  const busy = intent !== null;
  const blocked = busy || notice !== null;
  const labelFor = (key: MessageReactionKey) =>
    presets.find((preset) => preset.key === key)?.label ?? key;

  async function save(next: ReactionIntent) {
    if (inFlight.current || !mounted.current || !allowedRef.current) return;
    const startedIdentity = identityRef.current;
    const messageId = confirmedRef.current.messageId;
    inFlight.current = true;
    focusRescueRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setNotice(null);
    setIntent(next);
    setAnnouncement('Saving ' + labelFor(next.key) + ' reaction.');
    let result: MessageReactionResult;
    try {
      result = await action(scopeRef.current, messageId, next.key, next.active);
    } catch {
      result = {
        status: 'error',
        message: 'The server could not confirm your reaction. Retry to confirm it.',
        reload: false,
      };
    }
    if (!mounted.current || identityRef.current !== startedIdentity) return;
    inFlight.current = false;
    setIntent(null);
    if (result.status === 'saved' && result.value.messageId === messageId) {
      setConfirmed((current) => newerReactionState(current, result.value));
      publishMessageReaction(scopeRef.current, result.value);
      setAnnouncement('Reaction saved.');
      return;
    }
    const failure =
      result.status === 'error'
        ? result
        : { message: 'Reload the conversation to confirm your reaction.', reload: true };
    setNotice({ ...failure, intent: next });
    setAnnouncement('');
  }

  function choose(key: MessageReactionKey) {
    if (!ready || blocked || !canReact) return;
    const current = confirmedRef.current.reactions.find((reaction) => reaction.key === key);
    if (current) void save({ key, active: !current.viewerReacted });
  }

  function closeWithEscape(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== 'Escape' || !detailsRef.current?.open) return;
    event.preventDefault();
    detailsRef.current.open = false;
    summaryRef.current?.focus();
  }

  if (!canReact && !displayed.reactions.some((reaction) => reaction.count > 0) && !notice)
    return null;

  return (
    <div
      className={styles.root}
      data-message-reactions={initialState.messageId}
      data-history-controls=""
      role="group"
      aria-label={'Reactions to message by ' + authorName}
      aria-busy={busy ? 'true' : undefined}
    >
      <div className={styles.row}>
        {displayed.reactions
          .filter((reaction) => reaction.count > 0)
          .map((reaction) => {
            const preset = presets.find((item) => item.key === reaction.key);
            if (!preset) return null;
            const countLabel =
              reaction.count +
              ' ' +
              preset.label +
              (reaction.count === 1 ? ' reaction' : ' reactions');
            return canReact ? (
              <button
                key={reaction.key}
                type="button"
                className={styles.chip}
                data-selected={reaction.viewerReacted ? 'true' : undefined}
                disabled={!ready}
                aria-disabled={blocked ? 'true' : undefined}
                aria-pressed={reaction.viewerReacted}
                aria-label={
                  (reaction.viewerReacted ? 'Remove ' : 'Add ') +
                  preset.label +
                  ' reaction. ' +
                  countLabel +
                  (busy ? '. Saving.' : '')
                }
                onClick={() => choose(reaction.key)}
              >
                <span aria-hidden="true">{preset.symbol}</span>
                <span aria-hidden="true">{reaction.count}</span>
              </button>
            ) : (
              <span key={reaction.key} className={styles.chip}>
                <span aria-hidden="true">
                  {preset.symbol} {reaction.count}
                </span>
                <span className="sr-only">{countLabel}</span>
              </span>
            );
          })}
        {canReact ? (
          <details
            ref={detailsRef}
            className={styles.picker}
            name="message-reaction-picker"
            onKeyDown={closeWithEscape}
          >
            <summary ref={summaryRef} className={styles.add} aria-label="Add reaction">
              <Icon name="plus" size={14} />
              <span>React</span>
            </summary>
            <div className={styles.options}>
              {presets.map((preset) => {
                const selected =
                  displayed.reactions.find((reaction) => reaction.key === preset.key)
                    ?.viewerReacted ?? false;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    className={styles.option}
                    disabled={!ready}
                    aria-disabled={blocked ? 'true' : undefined}
                    aria-pressed={selected}
                    aria-label={(selected ? 'Remove ' : 'Add ') + preset.label + ' reaction'}
                    onClick={() => choose(preset.key)}
                  >
                    <span aria-hidden="true">{preset.symbol}</span>
                    <span>{preset.label}</span>
                    {selected ? <Icon name="check" size={12} /> : null}
                  </button>
                );
              })}
              <noscript>
                <p>Enable JavaScript in your browser to react.</p>
              </noscript>
            </div>
          </details>
        ) : null}
      </div>
      {busy ? <p className={styles.pending}>Saving…</p> : null}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      {notice ? (
        <div className={styles.notice} role="alert">
          <p>{notice.message}</p>
          {notice.reload || !canReact ? (
            <button
              type="button"
              className="td-btn td-btn-sm"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          ) : (
            <button
              type="button"
              className="td-btn td-btn-sm"
              onClick={() => {
                void save(notice.intent);
              }}
            >
              Retry
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
