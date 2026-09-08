import type { MessageThreadSummary } from './message-threads.js';
import type { MessageReactionState } from './message-reactions.js';
import { DomainError, type ProjectRole } from '@multiplayer/domain';
import type { Project } from './models.js';
import type { ChannelSummary, MessageSummary } from './query-types.js';
import { compareConversationRows, type ConversationAnchor } from './channel-conversation.js';

export interface ScopedChannelMetadata {
  project: Project;
  channel: ChannelSummary;
  viewerMembershipRole: ProjectRole | null;
}
export interface ChannelHistoryMessage extends MessageSummary {
  arrivalPosition: number;
}
export interface ChannelReadState {
  observedArrivalCeiling: number;
  readThrough: number;
  unreadCount: number;
  firstUnreadMessageId: string | null;
}
export interface ChannelHistoryQuery {
  limit?: number;
  before?: string;
  after?: string;
  focus?: 'unread';
}
export interface ChannelHistoryPage extends ScopedChannelMetadata {
  messages: ChannelHistoryMessage[];
  threadSummaries: MessageThreadSummary[];
  reactionStates: MessageReactionState[];
  canReact: boolean;
  order: 'oldest_first';
  arrivalCeiling: number;
  hasOlder: boolean;
  olderCursor: string | null;
  hasNewer: boolean;
  newerCursor: string | null;
  readState: ChannelReadState | null;
}
export interface ChannelUnreadList {
  project: Project;
  viewerMembershipRole: ProjectRole | null;
  channels: Array<{ channel: ChannelSummary; readState: ChannelReadState | null }>;
}
export const CHANNEL_HISTORY_LIMITS = { default: 25, max: 100, cursorLength: 2048 } as const;
export interface HistoryAnchor extends ConversationAnchor {
  ceiling: number;
}
export interface ParsedHistoryQuery {
  limit: number;
  direction: 'latest' | 'before' | 'after' | 'unread';
  anchor: HistoryAnchor | null;
}
export function invalidHistoryInput(message = 'Invalid channel history query'): never {
  throw new DomainError('INVALID_INPUT', message);
}
export function channelHistoryCursor(
  channelId: string,
  ceiling: number,
  row: ConversationAnchor,
): string {
  return `h1:${encodeURIComponent(channelId)}:${ceiling}:${row.createdAt}:${encodeURIComponent(row.id)}`;
}
export function parseChannelHistoryQuery(
  channelId: string,
  query: ChannelHistoryQuery = {},
): ParsedHistoryQuery {
  if (
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    Object.keys(query).some((key) => !['limit', 'before', 'after', 'focus'].includes(key))
  )
    invalidHistoryInput();
  const limit = query.limit ?? CHANNEL_HISTORY_LIMITS.default;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > CHANNEL_HISTORY_LIMITS.max ||
    query.limit === null
  )
    invalidHistoryInput('History limit must be between 1 and 100');
  const navigation = [query.before, query.after, query.focus].filter(
    (value) => value !== undefined,
  );
  if (navigation.length > 1 || (query.focus !== undefined && query.focus !== 'unread'))
    invalidHistoryInput();
  const cursor = query.before ?? query.after;
  let anchor: HistoryAnchor | null = null;
  if (query.before !== undefined || query.after !== undefined) {
    try {
      if (typeof cursor !== 'string' || cursor.length > CHANNEL_HISTORY_LIMITS.cursorLength)
        invalidHistoryInput('Invalid history cursor');
      const [version, channel, ceilingText, time, id, extra] = cursor.split(':');
      if (
        version !== 'h1' ||
        !channel ||
        !ceilingText ||
        !time ||
        !id ||
        extra !== undefined ||
        !/^(0|[1-9]\d*)$/.test(ceilingText) ||
        !/^(0|[1-9]\d*)$/.test(time)
      )
        invalidHistoryInput('Invalid history cursor');
      const ceiling = Number(ceilingText),
        createdAt = Number(time),
        decodedId = decodeURIComponent(id);
      if (
        decodeURIComponent(channel) !== channelId ||
        !decodedId ||
        decodedId.length > 300 ||
        !Number.isSafeInteger(ceiling) ||
        !Number.isSafeInteger(createdAt)
      )
        invalidHistoryInput('Invalid history cursor');
      anchor = { ceiling, createdAt, id: decodedId };
      if (channelHistoryCursor(channelId, ceiling, anchor) !== cursor)
        invalidHistoryInput('Invalid history cursor');
    } catch {
      invalidHistoryInput('Invalid history cursor');
    }
  }
  return {
    limit,
    anchor,
    direction:
      query.before !== undefined
        ? 'before'
        : query.after !== undefined
          ? 'after'
          : query.focus === 'unread'
            ? 'unread'
            : 'latest',
  };
}
export function validateHistoryMessageId(value: string): void {
  if (typeof value !== 'string' || !value || value.length > 300)
    invalidHistoryInput('Invalid message ID');
}
export function historyNavigation(
  channelId: string,
  ceiling: number,
  page: readonly ConversationAnchor[],
  fallback: ConversationAnchor | null,
  hasOlder: boolean,
  hasNewer: boolean,
) {
  const first = page[0] ?? fallback,
    last = page.at(-1) ?? fallback;
  return {
    hasOlder: Boolean(first && hasOlder),
    olderCursor: first && hasOlder ? channelHistoryCursor(channelId, ceiling, first) : null,
    hasNewer: Boolean(last && hasNewer),
    newerCursor: last && hasNewer ? channelHistoryCursor(channelId, ceiling, last) : null,
  };
}
export { compareConversationRows as compareHistoryRows };
