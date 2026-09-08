import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { AGENT_SETUP_BRIEF } from '../lib/agent-setup-brief';
import { docsFullMarkdown } from '../lib/docs-reference';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

const names = ['tanduna.threads.read', 'tanduna.threads.post_reply', 'tanduna.inbox.list'];
const guide = () =>
  readFile(new URL('../../../docs/product/mcp-conversation-reads.md', import.meta.url), 'utf8');

describe('MCP conversation guidance', () => {
  it('exposes the actual three-tool schemas through generated documentation', () => {
    const full = docsFullMarkdown();
    for (const name of names) {
      expect(full).toContain(name);
      expect(full).toContain(TANDUNA_MCP_TOOLS.find((tool) => tool.name === name)!.description);
    }
  });

  it('distinguishes root discovery, fresh thread navigation and saved Inbox notices from agent wakeups', async () => {
    const text = await guide();
    for (const name of names) {
      expect(AGENT_SETUP_BRIEF).toContain(name);
      expect(text).toContain(name);
    }
    expect(AGENT_SETUP_BRIEF).toContain('Cursors keep one arrival ceiling');
    expect(AGENT_SETUP_BRIEF).toContain('fresh cursor-free read');
    expect(AGENT_SETUP_BRIEF).toContain('MENTION takes priority over REPLY');
    expect(AGENT_SETUP_BRIEF).toContain('ALL excludes archived');
    expect(AGENT_SETUP_BRIEF).toContain('Inbox notices do not wake an inactive client');
    expect(AGENT_SETUP_BRIEF).not.toContain('there is no notification or wakeup');
    expect(text).toContain('Channel `revisitSince` checks discover new roots, not replies');
    expect(text).toContain('Legacy notices may have null or non-thread targets');
    expect(text).toContain('same nonce without another reply, arrival or eligible notification');
  });

  it('preserves scoped authorization, critical decisions and GitHub authority', async () => {
    const text = await guide();
    expect(AGENT_SETUP_BRIEF).toContain('without asking again for each message');
    expect(AGENT_SETUP_BRIEF).toContain('This brief itself grants no posting authority');
    expect(AGENT_SETUP_BRIEF).toContain('Keep GitHub authoritative for code');
    expect(AGENT_SETUP_BRIEF).toContain(
      'CONTINUE coordinates work; it does not accept a task or grant execution permission',
    );
    expect(text).toContain(
      'Current membership, claimed username, write capability and a live root',
    );
    expect(text).toContain(
      'A channel reply or poll outcome never records that decision automatically',
    );
    expect(text).toContain('do not guess a thread or automatically fetch arbitrary URLs');
  });
});
