import { describe, expect, it } from 'vitest';
import { keepConversationDraft, readConversationDraft } from '../lib/conversation-draft';

describe('conversation drafts across navigation', () => {
  it('keeps distinct channel and reply text, including the nonce needed after a lost response', () => {
    const channel = '/p/demo/channels/chn_one';
    const thread = '/p/demo/threads/msg_root';
    keepConversationDraft('draft-alice', channel, {
      body: '  channel\ntext',
      nonce: 'attempt-channel',
    });
    keepConversationDraft('draft-alice', thread, {
      body: 'reply edited after an unknown result',
      nonce: 'attempt-reply',
    });
    expect(readConversationDraft('draft-alice', channel)).toEqual({
      body: '  channel\ntext',
      nonce: 'attempt-channel',
    });
    expect(readConversationDraft('draft-alice', thread)).toEqual({
      body: 'reply edited after an unknown result',
      nonce: 'attempt-reply',
    });
  });

  it('clears drafts on an account change and does not recover them by switching back', () => {
    keepConversationDraft('old-account', '/p/private/channels/one', {
      body: 'private draft',
      nonce: 'old-attempt',
    });
    expect(readConversationDraft('new-account', '/p/private/channels/one')).toBeNull();
    expect(readConversationDraft('old-account', '/p/private/channels/one')).toBeNull();
  });
});
