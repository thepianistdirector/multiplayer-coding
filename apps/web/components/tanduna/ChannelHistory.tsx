'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import Link from 'next/link';
import type {
  ChannelHistoryPage,
  ChannelHistoryQuery,
  ChannelReadState,
} from '@multiplayer/server';
import type {
  AcknowledgeChannelReadAction,
  ChannelHistoryResult,
  ChannelHistoryScope,
  ReadChannelHistoryAction,
} from '../../lib/channel-history';
import type { ReactionPreset, SetMessageReactionAction } from '../../lib/message-reactions';
import { MessageReactions } from './MessageReactions';
import { MessageBody } from './MessageBody';
import { THREAD_SUMMARY_EVENT, type ThreadSummaryEvent } from '../../lib/message-threads';
import threadStyles from './ThreadedConversation.module.css';
import { Avatar } from './Avatar';
import { Empty } from './Empty';
import { MessageTime, messageTimestamp } from './MessageTime';
import { Tag } from './Tag';
import { humanize, plural } from './labels';

/*
 * Bounded channel history (T127).
 *
 * The component holds exactly one server-returned window at a time: the SSR
 * latest page, or the page a navigation request returned. Older, Newer, Latest
 * and Unread each replace the window; nothing is appended, nothing is
 * synthesized, and the server's readState is the only source of unread counts.
 *
 * Reading is acknowledged only for rows the IntersectionObserver has confirmed
 * on screen, re-checked against the sticky bar and composer, and only while the
 * document is visible and focused. The acknowledged position is remembered
 * monotonically so a stale or lower server answer can never start a loop.
 */

type WindowMode = 'latest' | 'older' | 'newer' | 'unread';

type HistoryWindow = {
  page: ChannelHistoryPage;
  mode: WindowMode;
  /** First-unread boundary for this window, fixed when the window loads; it survives auto-acknowledgement. */
  markerId: string | null;
};

type NavError = { message: string; reload: boolean; retry: WindowMode };

/** The control that started a pending navigation and whether the reader still owns it. */
type NavAnchor = {
  el: HTMLElement;
  top: number;
  hadFocus: boolean;
  lost: boolean;
  detach: () => void;
};
type AckNotice = { reload: boolean };

const TRANSPORT_FAILURE =
  'The connection failed before the server answered. The messages shown are unchanged.';
/** A missing or failed answer says nothing about whether the position was saved; only the wording below is claimed. */
const ACK_UNCONFIRMED = 'The server did not confirm your read position. Try again.';
/** A row counts as reached once this many pixels (or its whole height, if shorter) are inside the usable viewport. */
const MIN_VISIBLE_PX = 24;

/* Window helpers ----------------------------------------------------------- */

function markerFor(page: ChannelHistoryPage): string | null {
  const id = page.readState?.firstUnreadMessageId ?? null;
  if (id === null) return null;
  return page.messages.some((message) => message.id === id) ? id : null;
}

/** A refreshed latest window keeps the marker the reader already saw if that message is still present. */
function carryMarker(previous: string | null, page: ChannelHistoryPage): string | null {
  if (previous !== null && page.messages.some((message) => message.id === previous))
    return previous;
  return markerFor(page);
}

function freshWindow(page: ChannelHistoryPage): HistoryWindow {
  return { page, mode: 'latest', markerId: markerFor(page) };
}

function queryFor(mode: WindowMode, page: ChannelHistoryPage): ChannelHistoryQuery | null {
  switch (mode) {
    case 'older':
      return page.hasOlder && page.olderCursor ? { before: page.olderCursor } : null;
    case 'newer':
      return page.hasNewer && page.newerCursor ? { after: page.newerCursor } : null;
    case 'unread':
      return { focus: 'unread' };
    case 'latest':
      return {};
  }
}

function describe(mode: WindowMode, page: ChannelHistoryPage): string {
  const n = page.messages.length;
  if (n === 0) return mode === 'latest' ? '' : 'No messages in this range.';
  const count = plural(n, 'message');
  const start = page.hasOlder ? '' : ' This is the start of the channel.';
  switch (mode) {
    case 'latest':
      return `The latest ${count}.${page.hasOlder ? ' Older messages are available.' : start}`;
    case 'older':
      return `${count} from earlier in the channel.${start}`;
    case 'newer':
      return `${count} from later in the channel.${page.hasNewer ? '' : ' Choose Latest to see anything newer.'}`;
    case 'unread':
      return `${count} starting at your first unread.${page.hasNewer ? ' Newer messages are available.' : ''}`;
  }
}

function loadingLabel(mode: WindowMode): string {
  switch (mode) {
    case 'older':
      return 'Loading older…';
    case 'newer':
      return 'Loading newer…';
    case 'unread':
      return 'Loading unread…';
    case 'latest':
      return 'Loading latest…';
  }
}

/**
 * The part of the viewport not covered by sticky chrome: the location bar (and the
 * small-screen bar and strip above it) at the top, the sticky composer at the bottom.
 * Measured at evaluation time, so it follows the real layout at any width.
 */
function usableViewport(): { top: number; bottom: number } {
  let top = 0;
  let bottom = window.innerHeight;
  for (const el of document.querySelectorAll<HTMLElement>('.td-mobilebar, .td-subnav, .td-bar')) {
    const position = getComputedStyle(el).position;
    if (position !== 'sticky' && position !== 'fixed') continue;
    const rect = el.getBoundingClientRect();
    if (rect.height === 0 || rect.bottom <= 0 || rect.top > top + 1) continue;
    top = Math.max(top, rect.bottom);
  }
  for (const el of document.querySelectorAll<HTMLElement>('.td-composer')) {
    const position = getComputedStyle(el).position;
    if (position !== 'sticky' && position !== 'fixed') continue;
    const rect = el.getBoundingClientRect();
    if (rect.height === 0 || rect.top >= bottom) continue;
    bottom = Math.min(bottom, rect.top);
  }
  return { top, bottom };
}

/**
 * Whether any of a few points inside the row's on-screen rectangle actually hits
 * the row. Sticky chrome is already subtracted; this catches what the geometry
 * cannot see, such as the small-screen menu or another overlay covering the row.
 * Several points are tried so a partly uncovered row still counts as reached.
 */
function rowIsUnoccluded(row: HTMLElement, rect: DOMRect, top: number, bottom: number): boolean {
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, window.innerWidth);
  const above = Math.max(rect.top, top);
  const below = Math.min(rect.bottom, bottom);
  const width = right - left;
  const height = below - above;
  if (width <= 0 || height <= 0) return false;
  const inset = Math.min(4, width / 4, height / 4);
  const xs = [left + width / 2, left + inset, right - inset];
  const ys = [above + height / 2, above + inset, below - inset];
  for (const y of ys) {
    for (const x of xs) {
      const hit = document.elementFromPoint(x, y);
      if (hit !== null && row.contains(hit)) return true;
    }
  }
  return false;
}

/* Component ---------------------------------------------------------------- */

export function ChannelHistory({
  initialPage,
  scope,
  readAction,
  acknowledgeAction,
  reactionAction,
  reactionPresets,
  canWrite,
}: {
  initialPage: ChannelHistoryPage;
  scope: ChannelHistoryScope;
  readAction: ReadChannelHistoryAction;
  acknowledgeAction: AcknowledgeChannelReadAction;
  reactionAction: SetMessageReactionAction;
  reactionPresets: readonly ReactionPreset[];
  canWrite: boolean;
}) {
  const scopeKey = JSON.stringify([scope.slug, scope.channelId, scope.expectedActorId]);

  const [win, setWin] = useState<HistoryWindow>(() => freshWindow(initialPage));
  const [readState, setReadState] = useState<ChannelReadState | null>(initialPage.readState);
  const [pendingNav, setPendingNav] = useState<WindowMode | null>(null);
  const [navError, setNavError] = useState<NavError | null>(null);
  const [ackNotice, setAckNotice] = useState<AckNotice | null>(null);
  const [status, setStatus] = useState(() => describe('latest', initialPage));
  const [live, setLive] = useState('');

  // A new actor or channel starts from its own SSR page; the root may also remount by key.
  const [seenScope, setSeenScope] = useState(scopeKey);
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey);
    setWin(freshWindow(initialPage));
    setReadState(initialPage.readState);
    setPendingNav(null);
    setNavError(null);
    setAckNotice(null);
    setStatus(describe('latest', initialPage));
    setLive('');
  }

  // Latest values for async handlers and observers, so no stale closure decides anything.
  const winRef = useRef(win);
  winRef.current = win;
  const readStateRef = useRef(readState);
  readStateRef.current = readState;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const initialPageRef = useRef(initialPage);
  initialPageRef.current = initialPage;
  const mountedRef = useRef(false);

  const navSeqRef = useRef(0);
  const pendingRef = useRef(false);
  const lastInitialRef = useRef(initialPage);

  /** Highest server-confirmed read-through accepted so far; never lowered. */
  const readThroughRef = useRef<number | null>(initialPage.readState?.readThrough ?? null);
  /** Highest observed arrival ceiling among accepted snapshots; never lowered. */
  const ceilingRef = useRef<number | null>(initialPage.readState?.observedArrivalCeiling ?? null);
  /** Highest position this client has successfully acknowledged; never lowered. */
  const ackedPositionRef = useRef<number | null>(null);
  /** One acknowledgement at a time; after an unconfirmed answer nothing more is sent until the reader retries. */
  const ackRef = useRef({ inFlight: false, blocked: false });

  const listRef = useRef<HTMLOListElement>(null);
  const markerRef = useRef<HTMLLIElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const intersectingRef = useRef(new Set<Element>());
  const frameRef = useRef<number | null>(null);
  /**
   * The control that started the pending navigation, with whether it held focus
   * then and whether focus has since moved to something else. Restoration after
   * the response happens only while the reader still owns that control.
   */
  const anchorRef = useRef<NavAnchor | null>(null);
  const focusMarkerRef = useRef(false);

  const clearAnchor = useCallback(() => {
    anchorRef.current?.detach();
    anchorRef.current = null;
    focusMarkerRef.current = false;
  }, []);

  const setAnchor = useCallback(
    (el: HTMLElement) => {
      clearAnchor();
      const active = document.activeElement;
      const anchor: NavAnchor = {
        el,
        top: el.getBoundingClientRect().top,
        hadFocus: active === el,
        lost: false,
        detach: () => {},
      };
      // Focus arriving anywhere else (menu, composer, another control) ends ownership for good.
      const onFocusIn = (event: FocusEvent) => {
        if (event.target !== el) anchor.lost = true;
      };
      document.addEventListener('focusin', onFocusIn, true);
      anchor.detach = () => document.removeEventListener('focusin', onFocusIn, true);
      anchorRef.current = anchor;
    },
    [clearAnchor],
  );

  useEffect(() => clearAnchor, [clearAnchor]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The retained channel receives only the authoritative summary of its open thread.
  useEffect(() => {
    const update = (event: Event) => {
      const detail = (event as CustomEvent<ThreadSummaryEvent>).detail;
      if (
        !detail ||
        detail.scope.slug !== scopeRef.current.slug ||
        detail.scope.expectedActorId !== scopeRef.current.expectedActorId ||
        detail.scope.threadId !== detail.summary.rootMessageId
      )
        return;
      setWin((previous) => {
        if (!previous.page.messages.some((row) => row.id === detail.summary.rootMessageId))
          return previous;
        return {
          ...previous,
          page: {
            ...previous.page,
            threadSummaries: previous.page.threadSummaries.map((summary) =>
              summary.rootMessageId === detail.summary.rootMessageId ? detail.summary : summary,
            ),
          },
        };
      });
    };
    window.addEventListener(THREAD_SUMMARY_EVENT, update);
    return () => window.removeEventListener(THREAD_SUMMARY_EVENT, update);
  }, [scopeKey]);

  // Scoped refs reset with the scope. Declared before the initialPage effect so that effect sees the new baseline.
  useEffect(() => {
    navSeqRef.current += 1;
    pendingRef.current = false;
    ackRef.current = { inFlight: false, blocked: false };
    const baseline = initialPageRef.current.readState;
    readThroughRef.current = baseline?.readThrough ?? null;
    ceilingRef.current = baseline?.observedArrivalCeiling ?? null;
    ackedPositionRef.current = null;
    intersectingRef.current.clear();
    lastInitialRef.current = initialPageRef.current;
  }, [scopeKey]);

  /**
   * Adopts a server read-state snapshot whole, or not at all. A snapshot is
   * rejected when its read-through or its observed arrival ceiling is below a
   * value already accepted: a late pre-arrival snapshot with the same read-through
   * would otherwise erase a later, larger count. Counts are never merged.
   */
  const adoptReadState = useCallback((next: ChannelReadState | null) => {
    if (next === null) {
      readStateRef.current = null;
      setReadState(null);
      return;
    }
    const knownThrough = readThroughRef.current;
    const knownCeiling = ceilingRef.current;
    if (knownThrough !== null && next.readThrough < knownThrough) return;
    if (knownCeiling !== null && next.observedArrivalCeiling < knownCeiling) return;
    readThroughRef.current = next.readThrough;
    ceilingRef.current = next.observedArrivalCeiling;
    readStateRef.current = next;
    setReadState(next);
  }, []);

  // A server refresh (for example after the composer posts) hands over a new latest page.
  useEffect(() => {
    if (lastInitialRef.current === initialPage) return;
    lastInitialRef.current = initialPage;
    adoptReadState(initialPage.readState);
    if (winRef.current.mode === 'latest' && !pendingRef.current) {
      setWin((previous) => ({
        page: initialPage,
        mode: 'latest',
        markerId: carryMarker(previous.markerId, initialPage),
      }));
      setStatus(describe('latest', initialPage));
    }
  }, [initialPage, adoptReadState]);

  /* Navigation ------------------------------------------------------------- */

  const navigate = useCallback(
    async (mode: WindowMode, trigger: HTMLElement | null) => {
      if (pendingRef.current) return;
      const query = queryFor(mode, winRef.current.page);
      if (query === null) return;
      const token = ++navSeqRef.current;
      const key = scopeKeyRef.current;
      pendingRef.current = true;
      setPendingNav(mode);
      setNavError(null);
      if (trigger) setAnchor(trigger);

      let result: ChannelHistoryResult<ChannelHistoryPage>;
      try {
        result = await readAction(scopeRef.current, query);
      } catch {
        result = { status: 'error', message: TRANSPORT_FAILURE, reload: false };
      }
      if (!mountedRef.current || token !== navSeqRef.current || scopeKeyRef.current !== key) {
        clearAnchor();
        return;
      }
      pendingRef.current = false;
      setPendingNav(null);

      if (result.status === 'error') {
        clearAnchor();
        setNavError({ message: result.message, reload: result.reload, retry: mode });
        setLive('Loading failed. The messages shown are unchanged.');
        return;
      }
      const page = result.value;
      const markerId = markerFor(page);
      // With nothing unread the server falls back to the latest window; say so.
      const shownMode: WindowMode = mode === 'unread' && markerId === null ? 'latest' : mode;
      focusMarkerRef.current = shownMode === 'unread';
      setWin({ page, mode: shownMode, markerId });
      adoptReadState(page.readState);
      const text = describe(shownMode, page);
      setStatus(text);
      setLive(
        mode === 'unread' && shownMode === 'latest'
          ? `Nothing unread. ${text}`
          : text || 'No messages.',
      );
    },
    [readAction, adoptReadState, setAnchor, clearAnchor],
  );

  const onNav = (mode: WindowMode) => (event: MouseEvent<HTMLButtonElement>) => {
    void navigate(mode, event.currentTarget);
  };

  /*
   * After a response commits: keep the pressed control where it was so the page
   * does not jump, or for Unread move to the marker. Both happen only while the
   * reader still owns the initiating control. If focus went to the menu, the
   * composer or anything else while the request was in flight, the window loads
   * behind that interaction and nothing is scrolled or focused.
   */
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const wantMarker = focusMarkerRef.current;
    clearAnchor();
    if (!anchor || anchor.lost) return;
    const active = document.activeElement;
    const idle = !active || active === document.body || !active.isConnected;
    // Owned: still focused on the control; or nothing is focused and either the
    // control was never focused (pointer press) or it was just removed by this commit.
    const owned =
      active === anchor.el || (idle && (anchor.hadFocus ? !anchor.el.isConnected : true));
    if (!owned) return;

    if (wantMarker) {
      const marker = markerRef.current;
      if (marker) {
        marker.scrollIntoView({ block: 'start' });
        marker.focus({ preventScroll: true });
        return;
      }
    }
    if (anchor.el.isConnected) {
      const delta = anchor.el.getBoundingClientRect().top - anchor.top;
      if (Math.abs(delta) > 1) window.scrollBy(0, delta);
    } else if (anchor.hadFocus) {
      statusRef.current?.focus({ preventScroll: true });
    }
  }, [win.page, clearAnchor]);

  /* Acknowledgement -------------------------------------------------------- */

  // Evaluation is scheduled once per frame and always runs the latest evaluator.
  const evaluateRef = useRef<() => void>(() => undefined);
  const scheduleEvaluate = useCallback(() => {
    if (typeof window === 'undefined' || frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      evaluateRef.current();
    });
  }, []);

  const dispatchAck = useCallback(
    async (target: { id: string; position: number }) => {
      const ack = ackRef.current;
      if (ack.inFlight || ack.blocked) return;
      ack.inFlight = true;
      const key = scopeKeyRef.current;

      let result: ChannelHistoryResult<ChannelReadState>;
      try {
        result = await acknowledgeAction(scopeRef.current, target.id);
      } catch {
        result = { status: 'error', message: ACK_UNCONFIRMED, reload: false };
      }
      if (!mountedRef.current || scopeKeyRef.current !== key) return;
      ack.inFlight = false;

      if (result.status === 'ok') {
        const acked = ackedPositionRef.current;
        if (acked === null || target.position > acked) ackedPositionRef.current = target.position;
        adoptReadState(result.value);
        setAckNotice(null);
        scheduleEvaluate();
        return;
      }
      // Unconfirmed, not "not saved": the count stays as last confirmed and only an explicit retry sends again.
      ack.blocked = true;
      setAckNotice({ reload: result.reload });
    },
    [acknowledgeAction, adoptReadState, scheduleEvaluate],
  );

  const evaluate = useCallback(() => {
    if (readStateRef.current === null) return;
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
    if (!listRef.current) return;
    const { top, bottom } = usableViewport();
    if (bottom <= top) return;
    let best: { id: string; position: number } | null = null;
    for (const el of intersectingRef.current) {
      if (!(el instanceof HTMLElement) || !el.isConnected) continue;
      // Reaching reaction controls below a long message does not mean its body was seen.
      const body = el.querySelector<HTMLElement>('[data-history-body]');
      if (!body) continue;
      const rect = body.getBoundingClientRect();
      if (rect.height <= 0) continue;
      const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
      if (visible < Math.min(rect.height, MIN_VISIBLE_PX)) continue;
      if (!rowIsUnoccluded(body, rect, top, bottom)) continue;
      const position = Number(el.dataset.position);
      const id = el.dataset.id;
      if (!Number.isSafeInteger(position) || !id) continue;
      if (best === null || position > best.position) best = { id, position };
    }
    if (best === null) return;
    const known = Math.max(
      readThroughRef.current ?? Number.NEGATIVE_INFINITY,
      ackedPositionRef.current ?? Number.NEGATIVE_INFINITY,
    );
    if (best.position <= known) return;
    void dispatchAck(best);
  }, [dispatchAck]);
  evaluateRef.current = evaluate;

  const isMember = readState !== null;

  useEffect(() => {
    const list = listRef.current;
    if (!list || !isMember || typeof IntersectionObserver === 'undefined') return;
    const rows = list.querySelectorAll<HTMLElement>('[data-history-row]');
    if (rows.length === 0) return;
    const intersecting = intersectingRef.current;
    intersecting.clear();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) intersecting.add(entry.target);
          else intersecting.delete(entry.target);
        }
        scheduleEvaluate();
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    rows.forEach((row) => observer.observe(row));
    const onChange = () => scheduleEvaluate();
    const passive: AddEventListenerOptions = { passive: true };
    // An overlay (for example the small-screen menu) can close without any scroll;
    // focus, pointer, keyboard and native disclosure toggles are the recovery signals.
    const recovery: Array<[EventTarget, string, AddEventListenerOptions | undefined]> = [
      [window, 'scroll', passive],
      [window, 'resize', undefined],
      [window, 'focus', undefined],
      [document, 'visibilitychange', undefined],
      [document, 'focusin', passive],
      [document, 'pointerup', passive],
      [document, 'keyup', passive],
      [document, 'toggle', { capture: true, passive: true }],
    ];
    for (const [target, type, options] of recovery)
      target.addEventListener(type, onChange, options);
    return () => {
      observer.disconnect();
      intersecting.clear();
      for (const [target, type, options] of recovery)
        target.removeEventListener(type, onChange, options);
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [win.page, isMember, scheduleEvaluate]);

  /** Explicit retry: unblock and re-evaluate only the rows confirmed visible right now. Repeats are idempotent server-side. */
  const retryAck = () => {
    ackRef.current.blocked = false;
    setAckNotice(null);
    scheduleEvaluate();
  };

  /* Render ----------------------------------------------------------------- */

  const { page, mode, markerId } = win;
  const messages = page.messages;
  const channelName = page.channel.name;
  const unread = readState?.unreadCount ?? 0;
  const busy = pendingNav !== null;
  const showOlder = page.hasOlder && page.olderCursor !== null;
  const showNewer = page.hasNewer && page.newerCursor !== null;

  const button = (target: WindowMode, label: string, extraClass = '') => (
    <button
      type="button"
      className={`td-btn td-btn-sm${extraClass ? ` ${extraClass}` : ''}`}
      aria-disabled={busy ? 'true' : undefined}
      onClick={busy ? undefined : onNav(target)}
    >
      {pendingNav === target ? loadingLabel(target) : label}
    </button>
  );

  return (
    <div className="td-content td-history" data-mode={mode}>
      <h1 className="sr-only">#{channelName}</h1>
      <div className="td-history-bar">
        {showOlder ? button('older', 'Older') : null}
        <p ref={statusRef} tabIndex={-1} className="td-history-status">
          {status}
        </p>
        {unread > 0 ? (
          <button
            type="button"
            className="td-btn td-btn-sm td-history-unread"
            aria-label={`Show ${plural(unread, 'unread message')}`}
            aria-disabled={busy ? 'true' : undefined}
            onClick={busy ? undefined : onNav('unread')}
          >
            {pendingNav === 'unread' ? loadingLabel('unread') : 'Unread'}
            <span className="td-history-count">{unread}</span>
          </button>
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {live}
      </p>

      {navError ? (
        <div role="alert" className="td-notice td-history-notice" data-tone="danger">
          <p>{navError.message}</p>
          <div className="td-history-actions">
            {navError.reload ? (
              <button
                type="button"
                className="td-btn td-btn-sm"
                onClick={() => window.location.reload()}
              >
                Reload page
              </button>
            ) : (
              <button
                type="button"
                className="td-btn td-btn-sm"
                aria-disabled={busy ? 'true' : undefined}
                onClick={busy ? undefined : onNav(navError.retry)}
              >
                Retry
              </button>
            )}
            <button
              type="button"
              className="td-btn td-btn-sm td-btn-ghost"
              onClick={() => setNavError(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {messages.length === 0 ? (
        mode === 'latest' ? (
          <Empty
            title="No messages yet."
            body={
              canWrite ? 'Start the conversation below.' : 'Members start the conversation here.'
            }
          />
        ) : (
          <Empty
            title="No messages in this range."
            body="Choose Latest to return to the newest messages."
          />
        )
      ) : (
        <ol
          ref={listRef}
          className="td-thread td-history-list"
          aria-label={`Messages in #${channelName}`}
        >
          {messages.map((message) => {
            const at = messageTimestamp(message);
            const reactions = page.reactionStates.find((state) => state.messageId === message.id);
            const thread = page.threadSummaries?.find(
              (state) => state.rootMessageId === message.id,
            );
            return (
              <Fragment key={message.id}>
                {message.id === markerId ? (
                  <li
                    ref={markerRef}
                    role="separator"
                    aria-label="New messages"
                    tabIndex={-1}
                    className="td-history-marker"
                  >
                    <span>New messages</span>
                  </li>
                ) : null}
                <li
                  className="td-msg"
                  data-history-row=""
                  data-id={message.id}
                  data-position={message.arrivalPosition}
                >
                  <Avatar name={message.authorDisplayName} />
                  <div className="min-w-0">
                    <div className="td-msg-head">
                      <span className="td-msg-author">{message.authorDisplayName}</span>
                      {message.authorType !== 'HUMAN' ? (
                        <Tag tone="muted">{humanize(message.authorType)}</Tag>
                      ) : null}
                      {at !== null ? <MessageTime at={at} /> : null}
                    </div>
                    <p className="td-msg-body" data-history-body="">
                      <MessageBody body={message.body} mentions={message.mentions} />
                    </p>
                    {reactions ? (
                      <MessageReactions
                        key={`${scopeKey}:${message.id}`}
                        initialState={reactions}
                        scope={scope}
                        presets={reactionPresets}
                        canReact={page.canReact}
                        authorName={message.authorDisplayName}
                        action={reactionAction}
                      />
                    ) : null}
                    <Link
                      className={threadStyles.link}
                      href={`/p/${scope.slug}/threads/${message.id}`}
                      scroll={false}
                      prefetch={false}
                      data-thread-link={message.id}
                      aria-label={`Open thread by ${message.authorDisplayName}, ${plural(thread?.replyCount ?? 0, 'reply', 'replies')}`}
                    >
                      <span>
                        {thread?.replyCount
                          ? plural(thread.replyCount, 'reply', 'replies')
                          : 'Reply in thread'}
                      </span>
                      {thread?.viewerSubscribed ? <span>Subscribed</span> : null}
                      {thread?.lastReplyAt ? <MessageTime at={thread.lastReplyAt} /> : null}
                    </Link>
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ol>
      )}

      {/* Latest is always offered: it is also the recovery from a rejected cursor while this window is the latest one. */}
      <div className="td-history-bar td-history-bar-foot">
        {showNewer ? button('newer', 'Newer') : null}
        {button('latest', 'Latest')}
      </div>

      {ackNotice ? (
        <div role="status" className="td-notice td-history-notice" data-tone="danger">
          <p>{ACK_UNCONFIRMED}</p>
          <div className="td-history-actions">
            {ackNotice.reload ? (
              <button
                type="button"
                className="td-btn td-btn-sm"
                onClick={() => window.location.reload()}
              >
                Reload page
              </button>
            ) : (
              <button type="button" className="td-btn td-btn-sm" onClick={retryAck}>
                Retry
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
