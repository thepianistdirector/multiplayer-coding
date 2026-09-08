import { DomainError } from '@multiplayer/domain';
import { now } from '../ids.js';
import type { Notification, NotificationCategory } from '../models.js';
import {
  compareNotificationsNewestFirst,
  encodeInboxCursor,
  isNotificationCategory,
  normalizeInboxQuery,
  normalizeNotificationIds,
} from '../notification-triage.js';
import type { InboxNotification, InboxPage, InboxQuery } from '../query-types.js';
import { asEpoch } from './authz.js';
import type { PgContext } from './client.js';
import { withActor } from './client.js';

const NOTIFICATION_COLUMNS = `
  id, user_id, title, body, read, category, target_url, read_at, archived_at, created_at, reply_message_id, mention_message_id
`;

export function mapNotification(row: Record<string, unknown>): InboxNotification {
  const categoryValue = row.category;
  let category: NotificationCategory | null = null;
  if (categoryValue !== null && categoryValue !== undefined) {
    if (!isNotificationCategory(categoryValue)) {
      throw new DomainError('INVALID_STATE', 'Invalid notification category');
    }
    category = categoryValue;
  }
  if (typeof row.read !== 'boolean') {
    throw new DomainError('INVALID_STATE', 'Invalid notification read state');
  }
  return {
    id: asText(row.id, 'id'),
    userId: asText(row.user_id, 'userId'),
    title: asText(row.title, 'title'),
    body: asText(row.body, 'body'),
    read: row.read,
    category,
    ...(row.mention_message_id ? {mentionMessageId:asTextOrNull(row.mention_message_id,'mentionMessageId')} : {}),
    ...(row.reply_message_id ? {replyMessageId:asTextOrNull(row.reply_message_id,'replyMessageId')} : {}),
    targetUrl: asTextOrNull(row.target_url, 'targetUrl'),
    readAt: asEpochOrNull(row.read_at),
    archivedAt: asEpochOrNull(row.archived_at),
    createdAt: asEpoch(row.created_at),
  };
}

/** Compatibility query: returns every notification, including archived rows. */
export async function inbox(ctx: PgContext, userId: string): Promise<Notification[]> {
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(
      `SELECT ${NOTIFICATION_COLUMNS}
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [userId],
    );
    return (result.rows as Record<string, unknown>[]).map(mapNotification);
  });
}

export async function queryInbox(
  ctx: PgContext,
  userId: string,
  query: InboxQuery = {},
): Promise<InboxPage> {
  const normalized = normalizeInboxQuery(query);
  return withActor(ctx.pool, userId, async (tx) => {
    const values: unknown[] = [userId];
    const conditions = ['user_id = $1'];
    if (normalized.state === 'ARCHIVED') {
      conditions.push('archived_at IS NOT NULL');
    } else {
      conditions.push('archived_at IS NULL');
      if (normalized.state === 'READ') conditions.push('read = true');
      if (normalized.state === 'UNREAD') conditions.push('read = false');
    }
    if (normalized.category !== null) {
      values.push(normalized.category);
      conditions.push(`category = $${values.length}`);
    }
    if (normalized.cursor !== null) {
      values.push(normalized.cursor.createdAt, normalized.cursor.id);
      conditions.push(`(created_at, id) < ($${values.length - 1}::bigint, $${values.length}::text)`);
    }
    values.push(normalized.limit + 1);
    const result = await tx.query(
      `SELECT ${NOTIFICATION_COLUMNS}
       FROM notifications
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT $${values.length}`,
      values,
    );
    const rows = (result.rows as Record<string, unknown>[]).map(mapNotification);
    const hasMore = rows.length > normalized.limit;
    const items = rows.slice(0, normalized.limit);
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? encodeInboxCursor(items[items.length - 1]!) : null,
    };
  });
}

export async function markNotificationRead(
  ctx: PgContext,
  userId: string,
  notificationId: string,
  read: boolean,
): Promise<InboxNotification> {
  if (typeof read !== 'boolean') throw new DomainError('INVALID_INPUT', 'Invalid notification read state');
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(
      `UPDATE notifications
       SET read = $3,
           read_at = CASE WHEN $3 THEN COALESCE(read_at, $4) ELSE NULL END
       WHERE id = $1 AND user_id = $2
       RETURNING ${NOTIFICATION_COLUMNS}`,
      [notificationId, userId, read, now()],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Notification not found');
    return mapNotification(row);
  });
}

export async function archiveNotifications(
  ctx: PgContext,
  userId: string,
  notificationIds: readonly string[],
): Promise<InboxNotification[]> {
  const ids = normalizeNotificationIds(notificationIds);
  if (ids.length === 0) return [];
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(
      `UPDATE notifications
       SET archived_at = COALESCE(archived_at, $3)
       WHERE user_id = $1 AND id = ANY($2::text[])
       RETURNING ${NOTIFICATION_COLUMNS}`,
      [userId, ids, now()],
    );
    return (result.rows as Record<string, unknown>[])
      .map(mapNotification)
      .sort(compareNotificationsNewestFirst);
  });
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asTextOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asText(value, field);
}

function asEpochOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return asEpoch(value);
}
