import { DomainError } from '@multiplayer/domain';
import type { Notification, NotificationCategory } from './models.js';
import type { InboxNotification, InboxPage, InboxQuery, InboxStateFilter } from './query-types.js';

export const NOTIFICATION_CATEGORIES = [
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

const INBOX_STATES = ['ALL', 'UNREAD', 'READ', 'ARCHIVED'] as const satisfies readonly InboxStateFilter[];
const DEFAULT_INBOX_LIMIT = 50;
const MAX_INBOX_LIMIT = 100;
const MAX_ARCHIVE_BATCH = 100;

export interface DecodedInboxCursor {
  createdAt: number;
  id: string;
}

export interface NormalizedInboxQuery {
  state: InboxStateFilter;
  category: NotificationCategory | null;
  cursor: DecodedInboxCursor | null;
  limit: number;
}

export function isNotificationCategory(value: unknown): value is NotificationCategory {
  return typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

export function normalizeInboxQuery(query: InboxQuery = {}): NormalizedInboxQuery {
  const state = query.state ?? 'ALL';
  if (!(INBOX_STATES as readonly string[]).includes(state)) {
    throw new DomainError('INVALID_INPUT', 'Invalid inbox state');
  }
  if (query.category !== undefined && !isNotificationCategory(query.category)) {
    throw new DomainError('INVALID_INPUT', 'Invalid notification category');
  }
  const limit = query.limit ?? DEFAULT_INBOX_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_INBOX_LIMIT) {
    throw new DomainError('INVALID_INPUT', `Inbox limit must be between 1 and ${MAX_INBOX_LIMIT}`);
  }
  return {
    state,
    category: query.category ?? null,
    cursor: query.cursor ? decodeInboxCursor(query.cursor) : null,
    limit,
  };
}

export function encodeInboxCursor(item: Pick<Notification, 'createdAt' | 'id'>): string {
  return `${item.createdAt}:${encodeURIComponent(item.id)}`;
}

export function decodeInboxCursor(cursor: string): DecodedInboxCursor {
  const separator = cursor.indexOf(':');
  if (separator <= 0 || separator === cursor.length - 1) {
    throw new DomainError('INVALID_INPUT', 'Invalid inbox cursor');
  }
  const createdAt = Number(cursor.slice(0, separator));
  let id: string;
  try {
    id = decodeURIComponent(cursor.slice(separator + 1));
  } catch {
    throw new DomainError('INVALID_INPUT', 'Invalid inbox cursor');
  }
  if (!Number.isSafeInteger(createdAt) || createdAt < 0 || id.length === 0) {
    throw new DomainError('INVALID_INPUT', 'Invalid inbox cursor');
  }
  return { createdAt, id };
}

export function compareNotificationsNewestFirst(
  left: Pick<Notification, 'createdAt' | 'id'>,
  right: Pick<Notification, 'createdAt' | 'id'>,
): number {
  return right.createdAt - left.createdAt || right.id.localeCompare(left.id);
}

export function isAfterInboxCursor(
  item: Pick<Notification, 'createdAt' | 'id'>,
  cursor: DecodedInboxCursor,
): boolean {
  return item.createdAt < cursor.createdAt || (item.createdAt === cursor.createdAt && item.id.localeCompare(cursor.id) < 0);
}

export function actionableNotification(notification: Notification): InboxNotification {
  return {
    ...notification,
    category: notification.category ?? null,
    targetUrl: notification.targetUrl ?? null,
    readAt: notification.readAt ?? null,
    archivedAt: notification.archivedAt ?? null,
  };
}

export function notificationMatchesInboxState(notification: Notification, state: InboxStateFilter): boolean {
  if (state === 'ARCHIVED') return notification.archivedAt != null;
  if (notification.archivedAt != null) return false;
  if (state === 'READ') return notification.read;
  if (state === 'UNREAD') return !notification.read;
  return true;
}

export function pageNotifications(notifications: readonly Notification[], query: InboxQuery = {}): InboxPage {
  const normalized = normalizeInboxQuery(query);
  const matching = notifications
    .filter((notification) => notificationMatchesInboxState(notification, normalized.state))
    .filter((notification) => normalized.category === null || notification.category === normalized.category)
    .filter((notification) => normalized.cursor === null || isAfterInboxCursor(notification, normalized.cursor))
    .sort(compareNotificationsNewestFirst);
  const hasMore = matching.length > normalized.limit;
  const items = matching.slice(0, normalized.limit).map(actionableNotification);
  return {
    items,
    nextCursor: hasMore && items.length > 0 ? encodeInboxCursor(items[items.length - 1]!) : null,
  };
}

export function normalizeNotificationIds(notificationIds: readonly string[]): string[] {
  if (notificationIds.length > MAX_ARCHIVE_BATCH) {
    throw new DomainError('INVALID_INPUT', `At most ${MAX_ARCHIVE_BATCH} notifications can be archived at once`);
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const id of notificationIds) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new DomainError('INVALID_INPUT', 'Notification id is required');
    }
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}
