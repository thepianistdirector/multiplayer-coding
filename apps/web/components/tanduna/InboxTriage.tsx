'use client';

import Link from 'next/link';
import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefCallback,
} from 'react';
import { useFormStatus } from 'react-dom';
import { guardFormAction } from '../../lib/conversation-form';
import {
  describeEmptyView,
  describeOutcome,
  firstPageHref,
  nextPageHref,
  plural,
  reconcileRows,
  reconcileSelectionAfterArchive,
  secondaryMoment,
  transportRejection,
  type InboxActionState,
  type InboxEmptyContext,
  type InboxIntent,
  type InboxQueryView,
  type InboxRowView,
} from '../../lib/inbox-triage';
import { Empty } from './Empty';
import { Icon } from './Icon';
import styles from './InboxTriage.module.css';

type TriageAction = (state: InboxActionState, formData: FormData) => Promise<InboxActionState>;
type ClientState = InboxActionState & { responseNumber: number };

/**
 * Keyboard-first triage over one page of `queryInbox` results.
 *
 * The rows the server rendered are props; the latest action result is state. The
 * visible list is derived from both (`reconcileRows`), so an authoritative saved
 * record changes the list immediately and the revalidated server props then agree
 * with it. Selection is a list of notification ids; only ids still visible are
 * submitted, and only ids the server confirms archived are cleared. A rejected or
 * failed call changes neither rows nor selection: it fills the alert, moves focus
 * there, and offers one Retry that resubmits the same intent.
 *
 * Focus after a response is deliberate: the submit that was pressed is disabled
 * while pending, which drops focus to the document, so the response effect puts it
 * back on the same row's action (by saved notification id) when the row stays, on
 * the status notice when rows left the view or the bulk control disabled itself,
 * and on the alert when the change was not confirmed.
 */
export function InboxTriage({
  action,
  query,
  rows: serverRows,
  nextCursor,
  emptyContext,
}: {
  action: TriageAction;
  query: InboxQueryView;
  rows: InboxRowView[];
  nextCursor: string | null;
  emptyContext: InboxEmptyContext | null;
}) {
  const [selected, setSelected] = useState<readonly string[]>([]);
  const guarded = useMemo(
    () => guardFormAction<InboxActionState>(action, (_error, formData) => transportRejection(formData)),
    [action],
  );
  const recoverableAction = useMemo(
    () =>
      async (previous: ClientState, formData: FormData): Promise<ClientState> => {
        const next = await guarded(previous, formData);
        // Only ids the server returned leave the selection; unconfirmed ids stay selected.
        if (next.status === 'archived') {
          setSelected((current) => reconcileSelectionAfterArchive(current, next.archived));
        }
        return { ...next, responseNumber: previous.responseNumber + 1 };
      },
    [guarded],
  );
  const [state, formAction] = useActionState<ClientState, FormData>(recoverableAction, {
    status: 'idle',
    responseNumber: 0,
  });

  const rows = useMemo(() => reconcileRows(serverRows, state, query), [serverRows, state, query]);
  const outcome = useMemo(() => describeOutcome(state, query), [state, query]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const visibleSelected = rows.filter((row) => selectedSet.has(row.id)).map((row) => row.id);
  const allVisibleSelected = rows.length > 0 && visibleSelected.length === rows.length;

  const alertRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const handledResponse = useRef(0);

  // Row action buttons by notification id. One stable callback ref serves every row: the
  // node carries its id in a data attribute, and the returned cleanup (React 19 ref
  // cleanup) removes it on unmount, so the map holds only mounted controls and no ref is
  // read or written during render.
  const rowActionNodes = useRef(new Map<string, HTMLButtonElement>());
  const registerRowAction = useCallback<RefCallback<HTMLButtonElement>>((node) => {
    const id = node?.dataset.notificationId;
    if (!node || !id) return undefined;
    rowActionNodes.current.set(id, node);
    return () => {
      if (rowActionNodes.current.get(id) === node) rowActionNodes.current.delete(id);
    };
  }, []);

  // Focus moves only when a response arrives, never on first render or during ordinary
  // checkbox navigation. While a request is pending its submit control is disabled, which
  // drops keyboard focus to the document; the response decides where focus goes next:
  //   rejected / nothing archived  -> the alert (Retry is the next Tab stop)
  //   read-saved, row still here   -> that row's action, found by the saved notification id
  //   anything else                -> the status notice (rows left the view, or the bulk
  //                                   control is disabled again because selection cleared)
  useEffect(() => {
    if (state.responseNumber === 0 || handledResponse.current === state.responseNumber) return;
    handledResponse.current = state.responseNumber;
    if (state.status === 'rejected' || outcome?.tone === 'warning') {
      alertRef.current?.focus();
      return;
    }
    if (state.status === 'read-saved' && outcome?.rowRemains) {
      const node = rowActionNodes.current.get(state.saved.id);
      if (node?.isConnected) {
        if (focusWasLost(node, alertRef.current)) focusWhenEnabled(node);
        return;
      }
    }
    statusRef.current?.focus();
  }, [state, outcome]);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = visibleSelected.length > 0 && !allVisibleSelected;
    }
  }, [visibleSelected.length, allVisibleSelected]);

  const toggleRow = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const toggleAll = () =>
    setSelected((current) => {
      const visibleIds = rows.map((row) => row.id);
      if (allVisibleSelected) return current.filter((id) => !visibleIds.includes(id));
      return [...current, ...visibleIds.filter((id) => !current.includes(id))];
    });
  const clearSelection = () => setSelected([]);

  const retryIntent: InboxIntent | null =
    state.status === 'rejected' && state.reason !== 'invalid' && state.intent && intentIsActionable(state.intent)
      ? state.intent
      : null;

  const emptiedBy =
    rows.length === 0 && state.status === 'archived'
      ? 'archive'
      : rows.length === 0 && state.status === 'read-saved'
        ? state.saved.read
          ? 'marked-read'
          : 'marked-unread'
        : null;

  return (
    <div className={styles.triage}>
      {/* Nothing to select on an empty page, so the selection controls stay out of the way. */}
      {rows.length > 0 ? (
        <div className={styles.toolbar}>
          <label className={styles.selectAll}>
            <input
              ref={selectAllRef}
              type="checkbox"
              className={styles.checkbox}
              checked={allVisibleSelected}
              disabled={rows.length === 0}
              onChange={toggleAll}
              aria-label={`Select all ${plural(rows.length, 'notification')} on this page`}
            />
            <span>Select all</span>
          </label>
          <span className={styles.count}>
            {visibleSelected.length > 0 ? `${visibleSelected.length} selected` : 'None selected'}
          </span>
          <div className={styles.toolbarActions}>
            <form action={formAction}>
              <input type="hidden" name="intent" value="archive" />
              {visibleSelected.map((id) => (
                <input key={id} type="hidden" name="notificationId" value={id} />
              ))}
              <PendingButton
                className="td-btn td-btn-sm"
                disabled={visibleSelected.length === 0}
                pendingLabel="Archiving…"
                ariaLabel={
                  visibleSelected.length > 0
                    ? `Archive ${plural(visibleSelected.length, 'selected notification')}`
                    : 'Archive selected notifications'
                }
              >
                Archive{visibleSelected.length > 0 ? ` ${visibleSelected.length}` : ''}
              </PendingButton>
            </form>
            <button
              type="button"
              className="td-btn td-btn-ghost td-btn-sm"
              onClick={clearSelection}
              disabled={visibleSelected.length === 0}
            >
              Clear selection
            </button>
          </div>
        </div>
      ) : null}

      <div ref={alertRef} role="alert" tabIndex={-1} className={styles.live}>
        {state.status === 'rejected' ? (
          <div key={state.responseNumber} className="td-notice" data-tone="danger">
            <p className="font-medium text-[var(--text-primary)]">The change was not confirmed.</p>
            <p>{state.message}</p>
            <p>Your filter, this page, and your selection are unchanged.</p>
            {retryIntent ? (
              <form action={formAction} className={styles.retry}>
                <IntentFields intent={retryIntent} />
                <PendingButton className="td-btn td-btn-sm" pendingLabel="Retrying…">
                  {retryLabel(retryIntent)}
                </PendingButton>
              </form>
            ) : null}
          </div>
        ) : outcome && outcome.tone === 'warning' ? (
          <OutcomeNotice key={state.responseNumber} tone="danger" outcome={outcome} />
        ) : null}
      </div>

      <div ref={statusRef} role="status" tabIndex={-1} className={styles.live}>
        {outcome && outcome.tone === 'success' ? (
          <OutcomeNotice key={state.responseNumber} tone="success" outcome={outcome} />
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyView query={query} context={emptyContext} emptiedBy={emptiedBy} nextCursor={nextCursor} />
      ) : (
        <ul className={styles.list}>
          {rows.map((row) => {
            const isSelected = selectedSet.has(row.id);
            const secondary = secondaryMoment(row, query.state);
            const actionLabel = row.read ? 'Mark unread' : 'Mark read';
            return (
              <li
                key={row.id}
                className={styles.row}
                data-selected={isSelected ? 'true' : 'false'}
                data-read={row.read ? 'true' : 'false'}
              >
                <input
                  type="checkbox"
                  className={`${styles.checkbox} ${styles.rowCheck}`}
                  checked={isSelected}
                  onChange={() => toggleRow(row.id)}
                  aria-label={`Select: ${row.title}`}
                />
                <span className={`td-dot ${styles.rowDot}`} data-tone={row.read ? 'muted' : 'accent'} aria-hidden="true" />
                <div className={styles.rowMain}>
                  <p className={styles.title}>
                    {row.read ? null : <span className="sr-only">Unread: </span>}
                    <RowTitle row={row} />
                  </p>
                  {row.body ? <p className={styles.body}>{row.body}</p> : null}
                  <p className={styles.meta}>
                    {row.categoryLabel ? (
                      <>
                        <span>{row.categoryLabel}</span>
                        <span className={styles.metaSep} aria-hidden="true">
                          ·
                        </span>
                      </>
                    ) : null}
                    <time dateTime={row.created.iso}>{row.created.label}</time>
                    {secondary ? (
                      <>
                        <span className={styles.metaSep} aria-hidden="true">
                          ·
                        </span>
                        <span>
                          {secondary.label} <time dateTime={secondary.moment.iso}>{secondary.moment.label}</time>
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
                <form action={formAction} className={styles.rowAction}>
                  <input type="hidden" name="intent" value="read" />
                  <input type="hidden" name="notificationId" value={row.id} />
                  <input type="hidden" name="read" value={row.read ? 'false' : 'true'} />
                  <PendingButton
                    className="td-btn td-btn-ghost td-btn-sm"
                    pendingLabel="Saving…"
                    ariaLabel={`${actionLabel}: ${row.title}`}
                    buttonRef={registerRowAction}
                    notificationId={row.id}
                  >
                    {actionLabel}
                  </PendingButton>
                </form>
              </li>
            );
          })}
        </ul>
      )}

      {rows.length > 0 && (nextCursor || query.cursor) ? (
        <nav aria-label="Pagination" className={styles.pager}>
          {query.cursor ? (
            <Link href={firstPageHref(query)} className="td-btn td-btn-ghost td-btn-sm">
              First page
            </Link>
          ) : (
            <span />
          )}
          {nextCursor ? (
            <Link href={nextPageHref(query, nextCursor)} className="td-btn td-btn-sm">
              Next page
              <Icon name="arrow-right" size={14} />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

/** The title is the destination only when the server saved one; otherwise it is plain text. */
function RowTitle({ row }: { row: InboxRowView }) {
  if (!row.targetHref) return <>{row.title}</>;
  if (row.targetExternal) {
    return (
      <a href={row.targetHref} className={styles.titleLink} rel="noreferrer">
        {row.title}
        <Icon name="external" size={12} />
        <span className="sr-only"> (external link)</span>
      </a>
    );
  }
  return (
    <Link href={row.targetHref} className={styles.titleLink}>
      {row.title}
    </Link>
  );
}

function OutcomeNotice({
  tone,
  outcome,
}: {
  tone: 'success' | 'danger';
  outcome: { title: string; detail: string | null; link: { href: string; label: string } | null };
}) {
  return (
    <div className="td-notice" data-tone={tone}>
      <p className="font-medium text-[var(--text-primary)]">{outcome.title}</p>
      {outcome.detail ? <p>{outcome.detail}</p> : null}
      {outcome.link ? (
        <p>
          <Link href={outcome.link.href}>{outcome.link.label}</Link>
        </p>
      ) : null}
    </div>
  );
}

function EmptyView({
  query,
  context,
  emptiedBy,
  nextCursor,
}: {
  query: InboxQueryView;
  context: InboxEmptyContext | null;
  emptiedBy: 'archive' | 'marked-read' | 'marked-unread' | null;
  nextCursor: string | null;
}) {
  const empty = describeEmptyView(query, context, { emptiedBy, nextCursor });
  return (
    <Empty
      title={empty.title}
      body={empty.body}
      actions={
        empty.links.length > 0
          ? empty.links.map((link) => (
              <Link key={link.href} href={link.href} className="td-btn td-btn-sm">
                {link.label}
              </Link>
            ))
          : undefined
      }
    />
  );
}

/** Hidden fields that resubmit an intent exactly as it was first sent. */
function IntentFields({ intent }: { intent: InboxIntent }) {
  if (intent.kind === 'read') {
    return (
      <>
        <input type="hidden" name="intent" value="read" />
        <input type="hidden" name="notificationId" value={intent.notificationId} />
        <input type="hidden" name="read" value={intent.read ? 'true' : 'false'} />
      </>
    );
  }
  return (
    <>
      <input type="hidden" name="intent" value="archive" />
      {intent.notificationIds.map((id) => (
        <input key={id} type="hidden" name="notificationId" value={id} />
      ))}
    </>
  );
}

function intentIsActionable(intent: InboxIntent): boolean {
  return intent.kind === 'read' || intent.notificationIds.length > 0;
}

/**
 * True when nothing else legitimately holds focus: the document body (where Chrome
 * sends focus when the focused submit is disabled), the target itself, or a control
 * inside the alert (the Retry form, which disappears on success). If the person moved
 * to another control while the request was pending, their focus is left alone.
 */
function focusWasLost(target: HTMLElement, alert: HTMLElement | null): boolean {
  const active = document.activeElement;
  if (!active || active === document.body || active === target) return true;
  return alert !== null && alert.contains(active);
}

/**
 * The response and the end of the form's pending state are expected to commit
 * together, so the button is normally enabled when this runs. If it is still
 * disabled, a disabled element cannot take focus, so wait a frame and try again a
 * few times rather than leave focus on the document.
 */
function focusWhenEnabled(node: HTMLButtonElement, attempts = 8): void {
  if (!node.isConnected) return;
  if (!node.disabled) {
    node.focus();
    return;
  }
  if (attempts > 0) requestAnimationFrame(() => focusWhenEnabled(node, attempts - 1));
}

function retryLabel(intent: InboxIntent): string {
  if (intent.kind === 'read') return intent.read ? 'Retry: mark read' : 'Retry: mark unread';
  return `Retry: archive ${intent.notificationIds.length}`;
}

/**
 * Submit control that disables itself while its own form is in flight, so a row
 * or the bulk action cannot be sent twice. Success is never claimed here.
 */
function PendingButton({
  children,
  pendingLabel,
  className,
  disabled = false,
  ariaLabel,
  buttonRef,
  notificationId,
}: {
  children: ReactNode;
  pendingLabel: string;
  className: string;
  disabled?: boolean;
  ariaLabel?: string | undefined;
  /** Registers this control so the parent can return focus to it after a response. */
  buttonRef?: RefCallback<HTMLButtonElement> | undefined;
  /** The row's notification id, exposed on the node for the registration above. */
  notificationId?: string | undefined;
}) {
  const { pending } = useFormStatus();
  return (
    <>
      <button
        ref={buttonRef}
        data-notification-id={notificationId}
        type="submit"
        className={className}
        disabled={disabled || pending}
        aria-label={pending ? undefined : ariaLabel}
      >
        {pending ? pendingLabel : children}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? pendingLabel : ''}
      </span>
    </>
  );
}
