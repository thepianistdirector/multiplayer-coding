/**
 * Pure helpers for the Inbox triage surface.
 *
 * No React and no runtime import from the server package, so the Node Vitest
 * environment can test every rule directly and the client bundle stays small.
 * Types from `@multiplayer/server` are imported as types only.
 *
 * Three groups live here:
 *   - URL and query: the page reads `state`, `category` and `cursor` from the
 *     address, sanitizes them into an `InboxQueryView`, and builds every filter
 *     and pagination link from that view (a filter change always drops the cursor).
 *   - Form data and action state: the one server action dispatches on a hidden
 *     `intent` field; its result is a serializable `InboxActionState` the client
 *     renders. Nothing here claims success; it only describes saved records.
 *   - Reconciliation: how authoritative saved records change the visible rows and
 *     the selection. Partial archive results clear only the ids that came back.
 */

import type { InboxNotification, InboxQuery, InboxStateFilter, NotificationCategory } from '@multiplayer/server';

/* Constants ------------------------------------------------------------------ */

export const INBOX_PATH = '/me/inbox';

/** Rows per page. T056 defaults to 50 and caps at 100; 25 keeps a triage page scannable. */
export const INBOX_PAGE_SIZE = 25;

export const INBOX_STATES = ['ALL', 'UNREAD', 'READ', 'ARCHIVED'] as const satisfies readonly InboxStateFilter[];

export const INBOX_CATEGORIES = [
  'GENERAL',
  'MENTION',
  'REPLY',
  'PROJECT',
  'PROPOSAL',
  'TASK',
  'REVIEW',
  'RELEASE',
  'JAM',
] as const satisfies readonly NotificationCategory[];

/** Chat, polls, releases and jams are gone: an old notification keeps its label, but none of them gets a filter. */
const RETIRED_CATEGORIES: readonly string[] = ['MENTION', 'REPLY', 'PROPOSAL', 'RELEASE', 'JAM'];
export const INBOX_FILTERS = INBOX_CATEGORIES.filter((category) => !RETIRED_CATEGORIES.includes(category));

export type InboxState = (typeof INBOX_STATES)[number];
export type InboxCategory = (typeof INBOX_CATEGORIES)[number];

const STATE_LABEL: Record<InboxState, string> = {
  ALL: 'All',
  UNREAD: 'Unread',
  READ: 'Read',
  ARCHIVED: 'Archived',
};

const CATEGORY_LABEL: Record<InboxCategory, string> = {
  GENERAL: 'General',
  MENTION: 'Mention',
  REPLY: 'Reply',
  PROJECT: 'Project',
  PROPOSAL: 'Proposal',
  TASK: 'Task',
  REVIEW: 'Review',
  RELEASE: 'Release',
  JAM: 'Jam',
};

export function isInboxState(value: unknown): value is InboxState {
  return typeof value === 'string' && (INBOX_STATES as readonly string[]).includes(value);
}

export function isInboxCategory(value: unknown): value is InboxCategory {
  return typeof value === 'string' && (INBOX_CATEGORIES as readonly string[]).includes(value);
}

export function stateLabel(state: InboxState): string {
  return STATE_LABEL[state];
}

/** Label for a saved category. Never called for null: a legacy row without a category shows none. */
export function categoryLabel(category: InboxCategory): string {
  return CATEGORY_LABEL[category];
}

/* Query view ------------------------------------------------------------------ */

export interface InboxQueryView {
  state: InboxState;
  category: InboxCategory | null;
  cursor: string | null;
}

export const DEFAULT_INBOX_QUERY: InboxQueryView = { state: 'ALL', category: null, cursor: null };

/**
 * Short description of a filtered view for the location bar: "Unread · Review". The
 * unfiltered view gets none; a lone "All" there says nothing the filters do not.
 */
export function viewLabel(query: InboxQueryView): string | null {
  if (query.category) return `${stateLabel(query.state)} · ${categoryLabel(query.category)}`;
  return query.state === 'ALL' ? null : stateLabel(query.state);
}

export function buildInboxHref(query: Partial<InboxQueryView>): string {
  const params = new URLSearchParams();
  if (query.state && query.state !== 'ALL') params.set('state', query.state.toLowerCase());
  if (query.category) params.set('category', query.category.toLowerCase());
  if (query.cursor) params.set('cursor', query.cursor);
  const search = params.toString();
  return search.length > 0 ? `${INBOX_PATH}?${search}` : INBOX_PATH;
}

/** Changing the state filter starts from the first page of that view. */
export function stateHref(query: InboxQueryView, state: InboxState): string {
  return buildInboxHref({ state, category: query.category, cursor: null });
}

/** Changing the category filter starts from the first page of that view. */
export function categoryHref(query: InboxQueryView, category: InboxCategory | null): string {
  return buildInboxHref({ state: query.state, category, cursor: null });
}

export function firstPageHref(query: InboxQueryView): string {
  return buildInboxHref({ state: query.state, category: query.category, cursor: null });
}

export function nextPageHref(query: InboxQueryView, nextCursor: string): string {
  return buildInboxHref({ state: query.state, category: query.category, cursor: nextCursor });
}

/** The T056 query for a view. Optional fields are only present when set (exact optional types). */
export function toInboxQuery(query: InboxQueryView, limit = INBOX_PAGE_SIZE): InboxQuery {
  return {
    state: query.state,
    limit,
    cursor: query.cursor,
    ...(query.category ? { category: query.category } : {}),
  };
}

/* Search-param parsing -------------------------------------------------------- */

export type SearchParamValue = string | string[] | undefined;

export interface ParsedInboxSearch {
  query: InboxQueryView;
  /** Ordinary, recoverable problems with the address; the query above already ignores them. */
  problems: string[];
}

export const CURSOR_PROBLEM = 'The page marker in the address is not valid, so this shows the first page.';

function firstValue(value: SearchParamValue): string | null {
  if (Array.isArray(value)) return value.length > 0 ? (value[0] ?? null) : null;
  return typeof value === 'string' ? value : null;
}

function shorten(text: string, max = 40): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Mirrors the shape rule of T056's cursor decoder so an obviously broken marker
 * never reaches the server. The server remains the authority; the page also
 * recovers if it still rejects the cursor.
 */
export function isPlausibleInboxCursor(cursor: string): boolean {
  const separator = cursor.indexOf(':');
  if (separator <= 0 || separator === cursor.length - 1) return false;
  const createdAt = Number(cursor.slice(0, separator));
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) return false;
  try {
    return decodeURIComponent(cursor.slice(separator + 1)).length > 0;
  } catch {
    return false;
  }
}

export function parseInboxSearchParams(params: Record<string, SearchParamValue>): ParsedInboxSearch {
  const problems: string[] = [];
  let state: InboxState = 'ALL';
  let category: InboxCategory | null = null;
  let cursor: string | null = null;

  const rawState = firstValue(params.state)?.trim() ?? '';
  if (rawState.length > 0) {
    const upper = rawState.toUpperCase();
    if (isInboxState(upper)) state = upper;
    else problems.push(`“${shorten(rawState)}” is not an inbox view, so this shows All.`);
  }

  const rawCategory = firstValue(params.category)?.trim() ?? '';
  if (rawCategory.length > 0) {
    const filter = INBOX_FILTERS.find((item) => item === rawCategory.toUpperCase());
    if (filter) category = filter;
    else problems.push(`“${shorten(rawCategory)}” is not a notification category, so this shows every category.`);
  }

  const rawCursor = firstValue(params.cursor)?.trim() ?? '';
  if (rawCursor.length > 0) {
    if (isPlausibleInboxCursor(rawCursor)) cursor = rawCursor;
    else problems.push(CURSOR_PROBLEM);
  }

  return { query: { state, category, cursor }, problems };
}

/* Row view ------------------------------------------------------------------- */

export interface MomentView {
  at: number;
  iso: string;
  label: string;
}

export interface InboxRowView {
  id: string;
  title: string;
  body: string;
  read: boolean;
  category: InboxCategory | null;
  /** Null when no category was saved; the row then shows no category at all. */
  categoryLabel: string | null;
  /** A safe href from the saved `targetUrl`, or null when there is none to offer. */
  targetHref: string | null;
  targetExternal: boolean;
  created: MomentView;
  readAt: MomentView | null;
  archivedAt: MomentView | null;
}

const MOMENT = new Intl.DateTimeFormat('en', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

/** Saved instants are formatted explicitly in UTC on the server, so output is independent of any clock zone. */
export function formatInboxMoment(ms: number): string {
  if (!Number.isFinite(ms)) return 'Unknown time';
  return `${MOMENT.format(new Date(ms))} UTC`;
}

export function toMomentView(ms: number): MomentView {
  return {
    at: ms,
    iso: Number.isFinite(ms) ? new Date(ms).toISOString() : '',
    label: formatInboxMoment(ms),
  };
}

/**
 * Only a saved `targetUrl` becomes a link, and only when it is a same-site path or
 * an http(s) address. Anything else (empty, another scheme, a relative fragment)
 * leaves the row without a destination rather than guessing one.
 */
export function classifyTargetUrl(targetUrl: string | null | undefined): { href: string; external: boolean } | null {
  if (typeof targetUrl !== 'string') return null;
  const trimmed = targetUrl.trim();
  // Leave malformed paths as text. Browser URL parsing can change their destination.
  if (trimmed.length === 0 || /[\\\s]|%(?![0-9a-f]{2})/i.test(trimmed)) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return { href: trimmed, external: false };
  if (!/^https?:\/\/[^/?#]/i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'http:' || url.protocol === 'https:') return { href: url.href, external: true };
  } catch {
    return null;
  }
  return null;
}

export function toInboxRowView(notification: InboxNotification): InboxRowView {
  const target = classifyTargetUrl(notification.targetUrl);
  const category = isInboxCategory(notification.category) ? notification.category : null;
  return {
    id: notification.id,
    title: notification.title,
    body: notification.body,
    read: notification.read,
    category,
    categoryLabel: category ? categoryLabel(category) : null,
    targetHref: target?.href ?? null,
    targetExternal: target?.external ?? false,
    created: toMomentView(notification.createdAt),
    readAt: notification.readAt == null ? null : toMomentView(notification.readAt),
    archivedAt: notification.archivedAt == null ? null : toMomentView(notification.archivedAt),
  };
}

/** Same rule as the server's state filter, applied to a saved record the client already holds. */
export function rowMatchesState(row: Pick<InboxRowView, 'read' | 'archivedAt'>, state: InboxState): boolean {
  if (state === 'ARCHIVED') return row.archivedAt !== null;
  if (row.archivedAt !== null) return false;
  if (state === 'READ') return row.read;
  if (state === 'UNREAD') return !row.read;
  return true;
}

/** Which secondary timestamp, if any, explains the current view. */
export function secondaryMoment(
  row: InboxRowView,
  state: InboxState,
): { label: 'Read' | 'Archived'; moment: MomentView } | null {
  if (state === 'READ' && row.readAt) return { label: 'Read', moment: row.readAt };
  if (state === 'ARCHIVED' && row.archivedAt) return { label: 'Archived', moment: row.archivedAt };
  return null;
}

/* Intents and action state ----------------------------------------------------- */

export interface ReadIntent {
  kind: 'read';
  notificationId: string;
  read: boolean;
}

export interface ArchiveIntent {
  kind: 'archive';
  notificationIds: string[];
}

export type InboxIntent = ReadIntent | ArchiveIntent;

export type InboxRejectionReason = 'invalid' | 'server' | 'transport';

export type InboxActionState =
  | { status: 'idle' }
  | { status: 'read-saved'; intent: ReadIntent; saved: InboxRowView }
  | { status: 'archived'; intent: ArchiveIntent; archived: InboxRowView[] }
  | { status: 'rejected'; reason: InboxRejectionReason; message: string; intent: InboxIntent | null };

/** Distinct, non-empty ids in submission order. Duplicated checkboxes or hidden fields collapse to one. */
export function readNotificationIds(formData: FormData): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const value of formData.getAll('notificationId')) {
    if (typeof value !== 'string') continue;
    const id = value.trim();
    if (id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  return unique;
}

/**
 * The submitted intent, or null when the form is not one this surface sends. An
 * archive intent with no ids is returned as such so the caller can explain it.
 */
export function readInboxIntent(formData: FormData): InboxIntent | null {
  const intent = formData.get('intent');
  if (intent === 'archive') return { kind: 'archive', notificationIds: readNotificationIds(formData) };
  if (intent === 'read') {
    const notificationId = readNotificationIds(formData)[0];
    const read = formData.get('read');
    if (!notificationId || (read !== 'true' && read !== 'false')) return null;
    return { kind: 'read', notificationId, read: read === 'true' };
  }
  return null;
}

export const INBOX_TRANSPORT_FAILURE =
  'The connection failed before the server answered, so it is unknown whether the change was saved. Nothing shown here has changed. Retrying is safe: marking read or archiving again does not create a second change.';

export const INBOX_EMPTY_SELECTION = 'Select at least one notification to archive.';

export const INBOX_INVALID_REQUEST = 'The request was incomplete. Reload the inbox and try again.';

/** Client fallback for a rejected transport call: keep the intended action so it can be retried. */
export function transportRejection(formData: FormData): InboxActionState {
  return { status: 'rejected', reason: 'transport', message: INBOX_TRANSPORT_FAILURE, intent: readInboxIntent(formData) };
}

/** A submission the server action could not act on without guessing. */
export function invalidIntentRejection(intent: InboxIntent | null): InboxActionState {
  if (intent?.kind === 'archive' && intent.notificationIds.length === 0) {
    return { status: 'rejected', reason: 'invalid', message: INBOX_EMPTY_SELECTION, intent };
  }
  return { status: 'rejected', reason: 'invalid', message: INBOX_INVALID_REQUEST, intent };
}

/** Domain errors carry a string `code`; nothing else about an unknown error is trusted or shown. */
export function readDomainErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.length > 0 ? code : null;
}

export function describeInboxRejection(code: string | null): string {
  switch (code) {
    case 'NOT_FOUND':
      return 'That notification was not found in your inbox. It may have been removed since this page loaded.';
    case 'INVALID_INPUT':
      return 'The server rejected the request as invalid. Reload the inbox and try again.';
    case 'FORBIDDEN':
    case 'UNAUTHORIZED':
      return 'You are not allowed to change that notification.';
    default:
      return 'The server did not accept the change.';
  }
}

export function serverRejection(error: unknown, intent: InboxIntent | null): InboxActionState {
  return { status: 'rejected', reason: 'server', message: describeInboxRejection(readDomainErrorCode(error)), intent };
}

/* Reconciliation --------------------------------------------------------------- */

/**
 * Applies one authoritative read/unread record to the visible rows. A row that no
 * longer matches the view is removed; otherwise it is replaced in place so the
 * order the server returned is kept. A record for a row that is not on this page
 * is never inserted.
 */
export function applyReadResult(rows: readonly InboxRowView[], saved: InboxRowView, state: InboxState): InboxRowView[] {
  if (!rows.some((row) => row.id === saved.id)) return [...rows];
  if (!rowMatchesState(saved, state)) return rows.filter((row) => row.id !== saved.id);
  return rows.map((row) => (row.id === saved.id ? saved : row));
}

/**
 * Applies authoritative archive records. Only ids the server returned change: in
 * active views they leave the list, in the Archived view they stay and take the
 * saved record. Requested ids that did not come back are left exactly as they were.
 */
export function applyArchiveResult(
  rows: readonly InboxRowView[],
  archived: readonly InboxRowView[],
  state: InboxState,
): InboxRowView[] {
  const byId = new Map(archived.map((record) => [record.id, record] as const));
  if (state === 'ARCHIVED') return rows.map((row) => byId.get(row.id) ?? row);
  return rows.filter((row) => !byId.has(row.id));
}

/** The selection minus the ids the server confirmed. Unconfirmed ids stay selected. */
export function reconcileSelectionAfterArchive(
  selected: Iterable<string>,
  archived: readonly Pick<InboxRowView, 'id'>[],
): string[] {
  const confirmed = new Set(archived.map((record) => record.id));
  return Array.from(selected).filter((id) => !confirmed.has(id));
}

export function summarizeArchive(
  intent: ArchiveIntent,
  archived: readonly Pick<InboxRowView, 'id'>[],
): { archivedIds: string[]; missingIds: string[] } {
  const returned = new Set(archived.map((record) => record.id));
  return {
    archivedIds: intent.notificationIds.filter((id) => returned.has(id)),
    missingIds: intent.notificationIds.filter((id) => !returned.has(id)),
  };
}

/**
 * Visible rows given the rows the server rendered and the latest action result.
 * Idle and rejected states change nothing. After the page revalidates, the rows
 * already reflect the saved records and this becomes a no-op.
 */
export function reconcileRows(
  rows: readonly InboxRowView[],
  state: InboxActionState,
  query: InboxQueryView,
): InboxRowView[] {
  if (state.status === 'read-saved') return applyReadResult(rows, state.saved, query.state);
  if (state.status === 'archived') return applyArchiveResult(rows, state.archived, query.state);
  return [...rows];
}

/* Copy for outcomes and empty views -------------------------------------------- */

export interface InboxLink {
  href: string;
  label: string;
}

export interface InboxOutcome {
  tone: 'success' | 'warning';
  title: string;
  detail: string | null;
  link: InboxLink | null;
  /** False when the acted-on rows left this view, which is when focus moves to the status. */
  rowRemains: boolean;
}

function quoted(title: string): string {
  return `“${title}”`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Wording comes from the saved record only: its read flag and its saved readAt, never a new time. */
export function describeReadOutcome(saved: InboxRowView, query: InboxQueryView): InboxOutcome {
  const rowRemains = rowMatchesState(saved, query.state);
  const title = saved.read ? `Marked read: ${quoted(saved.title)}.` : `Marked unread: ${quoted(saved.title)}.`;
  const parts: string[] = [];
  if (saved.read && saved.readAt) parts.push(`Read ${saved.readAt.label}.`);
  let link: InboxLink | null = null;
  if (!rowRemains) {
    parts.push(`It no longer appears under ${stateLabel(query.state)}.`);
    const target: InboxState = saved.read ? 'READ' : 'UNREAD';
    link = { href: stateHref(query, target), label: `View ${stateLabel(target)}` };
  }
  return { tone: 'success', title, detail: parts.length > 0 ? parts.join(' ') : null, link, rowRemains };
}

export function describeArchiveOutcome(
  intent: ArchiveIntent,
  archived: readonly InboxRowView[],
  query: InboxQueryView,
): InboxOutcome {
  const { missingIds } = summarizeArchive(intent, archived);
  const count = archived.length;
  const requested = intent.notificationIds.length;
  const first = archived[0];

  if (count === 0 || !first) {
    return {
      tone: 'warning',
      title: 'Nothing was archived.',
      detail: `None of the ${plural(requested, 'requested notification')} came back from the server. They may have been removed since this page loaded.`,
      link: { href: firstPageHref(query), label: `Reload ${stateLabel(query.state)}` },
      rowRemains: true,
    };
  }

  const partial =
    missingIds.length > 0
      ? ` ${plural(missingIds.length, 'requested notification')} did not come back from the server and ${
          missingIds.length === 1 ? 'was' : 'were'
        } not changed.`
      : '';

  if (query.state === 'ARCHIVED') {
    return {
      tone: 'success',
      title: count === 1 ? `Already archived: ${quoted(first.title)}.` : `Already archived: ${plural(count, 'notification')}.`,
      detail: `${count === 1 ? 'It stays' : 'They stay'} under Archived. Nothing was deleted.${partial}`,
      link: null,
      rowRemains: true,
    };
  }

  return {
    tone: 'success',
    title: count === 1 ? `Archived ${quoted(first.title)}.` : `Archived ${plural(count, 'notification')}.`,
    detail: `${count === 1 ? 'It moved' : 'They moved'} out of ${stateLabel(query.state)} and ${
      count === 1 ? 'stays' : 'stay'
    } under Archived. Nothing was deleted.${partial}`,
    link: { href: stateHref(query, 'ARCHIVED'), label: 'View Archived' },
    rowRemains: false,
  };
}

export function describeOutcome(state: InboxActionState, query: InboxQueryView): InboxOutcome | null {
  if (state.status === 'read-saved') return describeReadOutcome(state.saved, query);
  if (state.status === 'archived') return describeArchiveOutcome(state.intent, state.archived, query);
  return null;
}

export interface InboxEmptyContext {
  /** Whether any active (not archived) notification exists for this person. */
  hasActive: boolean;
  /** Whether any archived notification exists for this person. */
  hasArchived: boolean;
}

export interface InboxEmptyView {
  title: string;
  body: string;
  links: InboxLink[];
}

/** How the page came to be empty after an authoritative action, when it did. */
export type InboxEmptiedBy = 'archive' | 'marked-read' | 'marked-unread';

export function describeEmptyView(
  query: InboxQueryView,
  context: InboxEmptyContext | null,
  options: { emptiedBy?: InboxEmptiedBy | null; nextCursor?: string | null } = {},
): InboxEmptyView {
  const allHref = stateHref(query, 'ALL');
  const viewAll: InboxLink = { href: allHref, label: 'View All' };
  const allCategories: InboxLink = { href: categoryHref(query, null), label: 'Show every category' };
  const archivedLink: InboxLink = { href: stateHref(query, 'ARCHIVED'), label: 'View Archived' };
  const inCategory = query.category ? ` in ${categoryLabel(query.category)}` : '';

  if (options.emptiedBy) {
    // Next page uses the server's still-valid boundary; "first page" drops the cursor entirely.
    const links: InboxLink[] = [];
    if (options.nextCursor) links.push({ href: nextPageHref(query, options.nextCursor), label: 'Next page' });
    if (query.cursor) links.push({ href: firstPageHref(query), label: `Back to the first page of ${stateLabel(query.state)}` });
    if (options.emptiedBy === 'archive') {
      links.push(archivedLink);
    } else {
      const target: InboxState = options.emptiedBy === 'marked-read' ? 'READ' : 'UNREAD';
      if (target !== query.state) links.push({ href: stateHref(query, target), label: `View ${stateLabel(target)}` });
    }
    if (query.state !== 'ALL') links.push(viewAll);
    if (options.emptiedBy === 'archive') {
      return {
        title: 'Everything on this page was archived.',
        body: 'Archived notifications stay under Archived. Nothing was deleted.',
        links,
      };
    }
    return {
      title: 'Nothing left on this page.',
      body: `The last notification here was ${options.emptiedBy === 'marked-read' ? 'marked read' : 'marked unread'} and no longer matches ${stateLabel(query.state)}.`,
      links,
    };
  }

  if (query.cursor) {
    const links: InboxLink[] = [{ href: firstPageHref(query), label: `Back to the first page of ${stateLabel(query.state)}` }];
    if (query.state !== 'ALL' || query.category) links.push(viewAll);
    return {
      title: 'No more notifications on this page.',
      body: 'The list may have changed since this page was opened. Start again from the first page.',
      links,
    };
  }

  if (query.state === 'ALL') {
    if (query.category) {
      return {
        title: `No ${categoryLabel(query.category)} notifications.`,
        body: 'Nothing active is saved in this category.',
        links: [allCategories],
      };
    }
    if (context && !context.hasActive && context.hasArchived) {
      return {
        title: 'No active notifications.',
        body: 'Everything in your inbox is archived. Archived notifications are kept, not deleted.',
        links: [archivedLink],
      };
    }
    return {
      // Notifications only: quest review messages can sit above this list, so the inbox itself is not empty.
      title: 'No notifications yet.',
      body: '',
      links: [],
    };
  }

  if (query.state === 'UNREAD') {
    return {
      title: 'You are caught up.',
      body: `No unread notifications${inCategory}.`,
      links: query.category ? [allCategories, viewAll] : [viewAll],
    };
  }

  if (query.state === 'READ') {
    return {
      title: `No read notifications${inCategory}.`,
      body: 'Notifications you mark read appear here until they are archived.',
      links: query.category ? [allCategories, viewAll] : [viewAll],
    };
  }

  return {
    title: `Nothing archived${inCategory}.`,
    body: 'Archiving keeps a notification out of the active views and holds it here. Nothing is deleted.',
    links: query.category ? [allCategories, viewAll] : [viewAll],
  };
}
