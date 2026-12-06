import { describe, expect, it } from 'vitest';
import type { MessageReactionState } from '@multiplayer/server';
import { newerReactionState, provisionalReaction } from '../lib/message-reactions';

const state: MessageReactionState = {
  messageId: 'msg_one',
  version: 4,
  reactions: [
    { key: 'like', count: 3, viewerReacted: false },
    { key: 'heart', count: 1, viewerReacted: true },
  ],
};
describe('reaction confirmation state', () => {
  it('shows a provisional count without inventing a confirmed version or mutating its source', () => {
    const result = provisionalReaction(state, { key: 'like', active: true });
    expect(result).toEqual({
      ...state,
      reactions: [{ key: 'like', count: 4, viewerReacted: true }, state.reactions[1]],
    });
    expect(state.reactions[0]).toEqual({ key: 'like', count: 3, viewerReacted: false });
    expect(provisionalReaction(result, { key: 'like', active: true })).toEqual(result);
    expect(provisionalReaction(state, { key: 'heart', active: false }).reactions[1]).toEqual({
      key: 'heart',
      count: 0,
      viewerReacted: false,
    });
  });
  it('does not restore stale counts when older history arrives after a save', () => {
    const saved = {
      ...state,
      version: 5,
      reactions: [{ key: 'like' as const, count: 4, viewerReacted: true }],
    };
    expect(newerReactionState(saved, state)).toBe(saved);
    expect(newerReactionState(state, saved)).toBe(saved);
    expect(newerReactionState(state, { ...saved, messageId: 'msg_other' })).toBe(state);
  });
});
