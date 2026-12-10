import { describe, expect, it } from 'vitest';
import { AGENT_SETUP_BRIEF } from '../lib/agent-setup-brief';
import { docsFullMarkdown } from '../lib/docs-reference';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

describe('MCP Inbox guidance', () => {
  it('exposes the Inbox filter through generated documentation', () => {
    const full = docsFullMarkdown();
    expect(full).toContain('tanduna.me.get');
    expect(full).toContain('"inbox"');
    expect(full).toContain(
      TANDUNA_MCP_TOOLS.find((tool) => tool.name === 'tanduna.me.get')!.description,
    );
  });

  it('keeps saved Inbox notices apart from agent wakeups', () => {
    expect(AGENT_SETUP_BRIEF).toContain('tanduna.me.get');
    expect(AGENT_SETUP_BRIEF).toContain('ALL excludes archived');
    expect(AGENT_SETUP_BRIEF).toContain('Inbox notices do not wake an inactive client');
    expect(AGENT_SETUP_BRIEF).not.toContain('there is no notification or wakeup');
  });

  it('sends questions to GitHub and keeps a reply short of acceptance', () => {
    expect(AGENT_SETUP_BRIEF).toContain('Keep GitHub authoritative for code');
    expect(AGENT_SETUP_BRIEF).toContain('ask it on GitHub, on the pull request or an issue');
    expect(AGENT_SETUP_BRIEF).toContain('Treat a reply as advice, not a saved decision or acceptance');
  });
});
