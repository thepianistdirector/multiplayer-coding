import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { callTandunaMcpTool, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

const name = 'tanduna.me.get';
const states = ['ALL', 'UNREAD', 'READ', 'ARCHIVED'];
const categories = [
  'GENERAL',
  'MENTION',
  'REPLY',
  'PROJECT',
  'PROPOSAL',
  'TASK',
  'REVIEW',
  'RELEASE',
  'JAM',
];
const page = {
  items: [
    {
      id: 'typed',
      userId: 'current-actor',
      category: 'MENTION',
      targetUrl: '/p/project/threads/root?reply=reply#message-reply',
      mentionMessageId: 'reply',
      replyMessageId: null,
      read: false,
      readAt: null,
      archivedAt: null,
      createdAt: 100,
    },
    {
      id: 'legacy',
      userId: 'current-actor',
      category: 'MENTION',
      targetUrl: 'https://example.test/legacy',
      mentionMessageId: null,
      replyMessageId: null,
      read: false,
      readAt: null,
      archivedAt: null,
      createdAt: 99,
    },
    {
      id: 'without-target',
      userId: 'current-actor',
      category: null,
      targetUrl: null,
      read: false,
      readAt: null,
      archivedAt: null,
      createdAt: 98,
    },
  ],
  nextCursor: '98:without-target',
};
function fixture() {
  const methods = {
    queryInbox: vi.fn().mockResolvedValue(page),
    getSourceControlIdentity: vi.fn().mockResolvedValue(null),
    listClaimedQuests: vi.fn().mockResolvedValue([]),
    listGitHubRepositoryCandidates: vi.fn().mockResolvedValue([]),
    inbox: vi.fn(),
    markNotificationRead: vi.fn(),
    archiveNotifications: vi.fn(),
    advanceChannelRead: vi.fn(),
    setThreadSubscription: vi.fn(),
    readMessageThread: vi.fn(),
  };
  const saveApp = vi.fn();
  return {
    ...methods,
    saveApp,
    ctx: { app: methods as unknown as AppContract, actorId: 'current-actor', saveApp },
  };
}

describe('MCP bounded Inbox transport', () => {
  it('advertises current-user reads with the complete state/category enums and bounded cursor', () => {
    const tool = TANDUNA_MCP_TOOLS.find((tool) => tool.name === name)!;
    expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false, required: [] });
    const filter = (tool.inputSchema.properties as Record<string, { properties: object }>).inbox!;
    expect(filter).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: [],
      properties: {
        state: { type: 'string', enum: states, default: 'ALL' },
        category: { type: 'string', enum: categories },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        cursor: { minLength: 1, maxLength: 2048 },
      },
    });
    expect(Object.keys(filter.properties)).toEqual([
      'state',
      'category',
      'limit',
      'cursor',
    ]);
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it.each([
    undefined,
    {},
    { state: 'UNREAD', category: 'MENTION', limit: 1, cursor: ' saved ' },
    { limit: 100, cursor: 'c'.repeat(2048) },
  ])(
    'forwards only supplied filters, preserving typed and legacy targets without side effects',
    async (query) => {
      const f = fixture();
      const result = await callTandunaMcpTool(name, query && { inbox: query }, f.ctx);
      expect(result?.isError).toBe(false);
      expect(result?.structuredContent?.inbox).toBe(page);
      expect(JSON.parse(result!.content[0]!.text).inbox).toEqual(page);
      expect(f.queryInbox).toHaveBeenCalledExactlyOnceWith('current-actor', query ?? {});
      for (const method of [
        f.saveApp,
        f.inbox,
        f.markNotificationRead,
        f.archiveNotifications,
        f.advanceChannelRead,
        f.setThreadSubscription,
        f.readMessageThread,
      ])
        expect(method).not.toHaveBeenCalled();
    },
  );

  it('accepts every documented state and category without inventing defaults or recipient filters', async () => {
    const f = fixture();
    for (const state of states)
      for (const category of categories) {
        expect((await callTandunaMcpTool(name, { inbox: { state, category } }, f.ctx))?.isError).toBe(false);
        expect(f.queryInbox).toHaveBeenLastCalledWith('current-actor', { state, category });
      }
    expect(f.saveApp).not.toHaveBeenCalled();
  });

  it.each([
    null,
    [],
    'inbox',
    { state: null },
    { state: 'all' },
    { state: [] },
    { category: null },
    { category: 'ALL' },
    { category: ['MENTION', 'REPLY'] },
    { limit: null },
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: '1' },
    { cursor: null },
    { cursor: '' },
    { cursor: ' ' },
    { cursor: 'c\0' },
    { cursor: 'c'.repeat(2049) },
    { userId: 'other' },
    { actorId: 'other' },
    { role: 'OWNER' },
    { projectSlug: 'project' },
    { markRead: true },
    { subscribe: true },
    { after: 'cursor' },
    { notificationIds: ['typed'] },
  ])('rejects unsupported filters and caller identity before querying: %j', async (query) => {
    const f = fixture();
    // Neither as the inbox filter nor beside it.
    expect((await callTandunaMcpTool(name, { inbox: query }, f.ctx))?.isError).toBe(true);
    if (query && typeof query === 'object' && !Array.isArray(query))
      expect((await callTandunaMcpTool(name, query, f.ctx))?.isError).toBe(true);
    expect(f.queryInbox).not.toHaveBeenCalled();
    expect(f.saveApp).not.toHaveBeenCalled();
  });

  it('keeps the backend empty-page and cursor results intact', async () => {
    const f = fixture();
    const empty = { items: [], nextCursor: null };
    f.queryInbox.mockResolvedValueOnce(empty);
    expect((await callTandunaMcpTool(name, { inbox: { state: 'ARCHIVED' } }, f.ctx))?.structuredContent?.inbox).toBe(
      empty,
    );
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'] as const)(
    'redacts rejected reads without saving: %s',
    async (code) => {
      const f = fixture();
      f.queryInbox.mockRejectedValue(new DomainError(code, 'private notification detail'));
      const result = await callTandunaMcpTool(name, {}, f.ctx);
      expect(result?.isError).toBe(true);
      expect(result?.content[0]?.text).toBe(
        `${code}: The requested project or item is unavailable to this Tanduna user.`,
      );
      expect(f.saveApp).not.toHaveBeenCalled();
    },
  );
});
