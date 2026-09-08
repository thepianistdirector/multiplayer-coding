import type { ChannelHistoryPage, ChannelHistoryQuery, ChannelReadState } from '@multiplayer/server';

export interface ChannelHistoryScope {
  slug: string;
  channelId: string;
  expectedActorId: string | null;
}
export type ChannelHistoryResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'error'; message: string; reload: boolean };
export type ReadChannelHistoryAction = (
  scope: ChannelHistoryScope,
  query: ChannelHistoryQuery,
) => Promise<ChannelHistoryResult<ChannelHistoryPage>>;
export type AcknowledgeChannelReadAction = (
  scope: ChannelHistoryScope,
  throughMessageId: string,
) => Promise<ChannelHistoryResult<ChannelReadState>>;
