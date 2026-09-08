import type {
  MessageThreadPage,
  MessageThreadQuery,
  MessageThreadSummary,
} from '@multiplayer/server';
import type { ComposerState } from './conversation-form';

export interface MessageThreadScope {
  slug: string;
  threadId: string;
  expectedActorId: string | null;
}
export type ThreadResult<T> =
  { status: 'ok'; value: T } | { status: 'error'; message: string; reload: boolean };
export type ReadMessageThreadAction = (
  scope: MessageThreadScope,
  query: MessageThreadQuery,
) => Promise<ThreadResult<MessageThreadPage>>;
export type PostThreadReplyAction = (
  scope: MessageThreadScope,
  data: FormData,
) => Promise<ComposerState>;
export type SetThreadSubscriptionAction = (
  scope: MessageThreadScope,
  active: boolean,
) => Promise<ThreadResult<MessageThreadSummary>>;

export const THREAD_SUMMARY_EVENT = 'td:thread-summary';
export interface ThreadSummaryEvent {
  scope: MessageThreadScope;
  summary: MessageThreadSummary;
}

export function publishThreadSummary(
  scope: MessageThreadScope,
  summary: MessageThreadSummary,
): void {
  window.dispatchEvent(
    new CustomEvent<ThreadSummaryEvent>(THREAD_SUMMARY_EVENT, { detail: { scope, summary } }),
  );
}
