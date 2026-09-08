import { canReadMentionNotification } from './message-mentions.js';
import { DomainError } from '@multiplayer/domain';
import type { AppDatabase, Message, Notification } from './models.js';
import type { ChannelHistoryMessage, ScopedChannelMetadata } from './channel-history.js';
import { parseChannelHistoryQuery } from './channel-history.js';
import type { MessageReactionState } from './message-reactions.js';
export interface MessageThreadQuery {
  limit?: number;
  before?: string;
  after?: string;
  focus?: string;
}
export interface MessageThreadSummary {
  rootMessageId: string;
  replyCount: number;
  lastReplyAt: number | null;
  viewerSubscribed: boolean;
}
export interface MessageThreadPage extends ScopedChannelMetadata {
  root: ChannelHistoryMessage;
  replies: ChannelHistoryMessage[];
  summary: MessageThreadSummary;
  canReply: boolean;
  canReact: boolean;
  canSubscribe: boolean;
  reactionStates: MessageReactionState[];
  arrivalCeiling: number;
  hasOlder: boolean;
  olderCursor: string | null;
  hasNewer: boolean;
  newerCursor: string | null;
}
export interface ThreadSubscription {
  rootMessageId: string;
  projectId: string;
  channelId: string;
  userId: string;
}
export function threadScopeKey(projectId: string, channelId: string, rootId: string): string {
  return JSON.stringify([projectId, channelId, rootId]);
}
export function parseThreadQuery(scope: string, query: MessageThreadQuery = {}) {
  if (
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    Object.keys(query).some((k) => !['limit', 'before', 'after', 'focus'].includes(k))
  )
    throw new DomainError('INVALID_INPUT', 'Invalid thread query');
  if (
    query.focus !== undefined &&
    (typeof query.focus !== 'string' ||
      !query.focus ||
      query.focus.length > 300 ||
      query.before !== undefined ||
      query.after !== undefined)
  )
    throw new DomainError('INVALID_INPUT', 'Invalid thread focus');
  const { focus: _focus, ...navigation } = query;
  return parseChannelHistoryQuery(scope, navigation);
}
export function validateThreadNonce(nonce: string): void {
  if (typeof nonce !== 'string' || !nonce.trim() || nonce.length > 200 || nonce.includes('\0'))
    throw new DomainError('INVALID_INPUT', 'Invalid thread nonce');
}
export function validateThreadReply(body: string, nonce: string): void {
  validateThreadNonce(nonce);
  if (typeof body !== 'string' || !body.trim() || body.length > 10000 || body.includes('\0'))
    throw new DomainError('INVALID_INPUT', 'Invalid thread reply');
}
export function isLiveThreadMessage(db: AppDatabase, message: Message): boolean {
  return (
    message.deletedAt === null &&
    (!message.threadRootId ||
      db.messages.some(
        (r) =>
          r.id === message.threadRootId &&
          r.projectId === message.projectId &&
          r.channelId === message.channelId &&
          !r.threadRootId &&
          r.deletedAt === null,
      ))
  );
}
export function canReadReplyNotification(
  db: AppDatabase,
  notification: Notification,
  actor: string,
): boolean {
  if (!canReadMentionNotification(db, notification, actor)) return false;
  if (!notification.replyMessageId) return true;
  const reply = db.messages.find((m) => m.id === notification.replyMessageId);
  if (!reply?.threadRootId || !isLiveThreadMessage(db, reply)) return false;
  // Inbox is a membership feature even when the linked conversation is public.
  return db.projectMembers.some((m) => m.projectId === reply.projectId && m.userId === actor);
}
export function threadSummariesFile(
  db: AppDatabase,
  roots: readonly string[],
  viewer: string | null,
): MessageThreadSummary[] {
  const selected = new Set(roots);
  const liveRoots = new Map(
    db.messages
      .filter((m) => selected.has(m.id) && !m.threadRootId && m.deletedAt === null)
      .map((m) => [m.id, m]),
  );
  const summaries = new Map(
    roots.map((rootMessageId) => [
      rootMessageId,
      { rootMessageId, replyCount: 0, lastReplyAt: null as number | null, viewerSubscribed: false },
    ]),
  );
  for (const reply of db.messages) {
    const root = reply.threadRootId ? liveRoots.get(reply.threadRootId) : undefined;
    if (
      !root ||
      reply.deletedAt !== null ||
      reply.projectId !== root.projectId ||
      reply.channelId !== root.channelId
    )
      continue;
    const summary = summaries.get(root.id)!;
    summary.replyCount++;
    summary.lastReplyAt = Math.max(summary.lastReplyAt ?? 0, reply.createdAt);
  }
  if (viewer) {
    const memberProjects = new Set(
      db.projectMembers.filter((m) => m.userId === viewer).map((m) => m.projectId),
    );
    for (const subscription of db.threadSubscriptions) {
      const root = liveRoots.get(subscription.rootMessageId);
      if (
        root &&
        subscription.userId === viewer &&
        subscription.projectId === root.projectId &&
        subscription.channelId === root.channelId &&
        memberProjects.has(root.projectId)
      )
        summaries.get(root.id)!.viewerSubscribed = true;
    }
  }
  return roots.map((root) => summaries.get(root)!);
}
