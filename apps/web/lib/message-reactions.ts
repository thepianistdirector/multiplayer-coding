import type { MessageReactionKey, MessageReactionState } from '@multiplayer/server';
import type { ChannelHistoryScope } from './channel-history';

export interface ReactionPreset {
  key: MessageReactionKey;
  symbol: string;
  label: string;
}

export interface ReactionIntent {
  key: MessageReactionKey;
  active: boolean;
}

export type MessageReactionResult =
  | { status: 'saved'; value: MessageReactionState }
  | { status: 'error'; message: string; reload: boolean };

export type SetMessageReactionAction = (
  scope: ChannelHistoryScope,
  messageId: string,
  key: MessageReactionKey,
  active: boolean,
) => Promise<MessageReactionResult>;

export const MESSAGE_REACTION_EVENT = 'td:message-reaction-state';
export interface MessageReactionEvent {
  scope: ChannelHistoryScope;
  state: MessageReactionState;
}

/** Share only a confirmed server result with other mounted views of the same message. */
export function publishMessageReaction(
  scope: ChannelHistoryScope,
  state: MessageReactionState,
): void {
  window.dispatchEvent(
    new CustomEvent<MessageReactionEvent>(MESSAGE_REACTION_EVENT, {
      detail: { scope, state },
    }),
  );
}

/** A provisional view retains its confirmed version; only the server advances it. */
export function provisionalReaction(
  state: MessageReactionState,
  intent: ReactionIntent,
): MessageReactionState {
  return {
    ...state,
    reactions: state.reactions.map((reaction) => {
      if (reaction.key !== intent.key || reaction.viewerReacted === intent.active) return reaction;
      return {
        ...reaction,
        count: Math.max(0, reaction.count + (intent.active ? 1 : -1)),
        viewerReacted: intent.active,
      };
    }),
  };
}

export function newerReactionState(
  current: MessageReactionState,
  next: MessageReactionState,
): MessageReactionState {
  return next.messageId === current.messageId && next.version >= current.version ? next : current;
}
