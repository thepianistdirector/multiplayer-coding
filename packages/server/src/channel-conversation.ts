import { mentionsForMessage } from './message-mentions.js';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { ChannelSummary, MessageSummary } from './query-types.js';

export interface ChannelConversationQuery { limit?: number; after?: string; since?: number }
export interface ChannelConversationPage {
  project: { id: string; slug: string; name: string };
  channel: ChannelSummary;
  messages: MessageSummary[];
  order: 'oldest_first';
  /** Inclusive timestamp for a later revisit without after; deduplicate returned message IDs. */
  revisitSince: number | null;
  hasMore: boolean;
  /** Last returned row, retained on an empty page; usable even when hasMore is false. */
  nextCursor: string | null;
}
export const CHANNEL_CONVERSATION_LIMITS = { default: 25, max: 100, cursorLength: 2048 } as const;
export interface ConversationAnchor { createdAt: number; id: string }
export function invalidConversationCursor(): never {
  throw new DomainError('INVALID_INPUT', 'Invalid conversation cursor for this channel');
}
export function conversationCursor(channelId: string, row: ConversationAnchor): string {
  return `v1:${encodeURIComponent(channelId)}:${row.createdAt}:${encodeURIComponent(row.id)}`;
}
export function parseConversationQuery(channelId: string, query: ChannelConversationQuery = {}) {
  if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).some(key => !['limit', 'after', 'since'].includes(key))) {
    throw new DomainError('INVALID_INPUT', 'Invalid conversation query');
  }
  const limit = query.limit === undefined ? CHANNEL_CONVERSATION_LIMITS.default : query.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > CHANNEL_CONVERSATION_LIMITS.max) {
    throw new DomainError('INVALID_INPUT', 'Conversation limit must be between 1 and 100');
  }
  if (query.since !== undefined && (!Number.isSafeInteger(query.since) || query.since < 0)) {
    throw new DomainError('INVALID_INPUT', 'Conversation since must be a nonnegative integer timestamp');
  }
  let anchor: ConversationAnchor | null = null;
  if (query.after !== undefined) {
    try {
      if (typeof query.after !== 'string' || query.after.length > CHANNEL_CONVERSATION_LIMITS.cursorLength) invalidConversationCursor();
      const [version, channel, time, id, extra] = query.after.split(':');
      if (version !== 'v1' || !channel || !time || !id || extra !== undefined || !/^(0|[1-9]\d*)$/.test(time)) invalidConversationCursor();
      const createdAt = Number(time);
      const decodedId = decodeURIComponent(id);
      if (decodeURIComponent(channel) !== channelId || !decodedId || decodedId.length > 300 || !Number.isSafeInteger(createdAt)) invalidConversationCursor();
      anchor = { createdAt, id: decodedId };
      if (conversationCursor(channelId, anchor) !== query.after) invalidConversationCursor();
    } catch { invalidConversationCursor(); }
  }
  if (anchor && query.since !== undefined && anchor.createdAt < query.since) invalidConversationCursor();
  return { limit, anchor, since: query.since };
}

/** Same byte ordering as PostgreSQL COLLATE "C", independent of locale. */
export function compareConversationRows(a: ConversationAnchor, b: ConversationAnchor): number {
  return a.createdAt - b.createdAt || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id));
}

export async function readChannelConversation(
  app: MultiplayerApp, projectSlug: string, channelId: string, viewerId: string | null,
  query: ChannelConversationQuery = {},
): Promise<ChannelConversationPage> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  // Match the existing channel/message RLS boundary, including private organization members.
  if ((project.visibility !== 'PUBLIC' || project.status === 'DRAFT') && !app.db.projectMembers.some(member => member.projectId === project.id && member.userId === viewerId)) {
    throw new DomainError('NOT_FOUND', 'Channel not found');
  }
  const channel = app.db.channels.find(row => row.id === channelId && row.projectId === project.id);
  if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
  const { limit, anchor, since } = parseConversationQuery(channelId, query);
  const rows = app.db.messages.filter(row => row.channelId === channelId && row.projectId === project.id && !row.threadRootId);
  if (anchor && !rows.some(row => row.id === anchor.id && row.createdAt === anchor.createdAt)) invalidConversationCursor();
  const ordered = rows.filter(row => row.deletedAt === null && (since === undefined || row.createdAt >= since) && (!anchor || compareConversationRows(row, anchor) > 0))
    .sort(compareConversationRows).slice(0, limit + 1);
  const page = ordered.slice(0, limit);
  return {
    project: { id: project.id, slug: project.slug, name: project.name },
    channel: { id: channel.id, name: channel.name }, order: 'oldest_first',
    revisitSince: page.at(-1)?.createdAt ?? anchor?.createdAt ?? since ?? null, hasMore: ordered.length > limit,
    nextCursor: page.length ? conversationCursor(channelId, page[page.length - 1]!) : query.after ?? null,
    messages: page.map(row => ({ id: row.id, body: row.body, mentions: mentionsForMessage(app.db,row), createdAt: row.createdAt, authorType: row.authorType,
      authorDisplayName: app.db.users.find(user => user.id === row.authorUserId)?.displayName ?? row.authorType })),
  };
}
