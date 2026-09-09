import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { callTandunaMcpTool, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

const readName = 'tanduna.threads.read';
const postName = 'tanduna.threads.post_reply';
const scope = { projectSlug: 'project', threadId: 'root' };
const message = {
  id: 'reply',
  projectId: 'p',
  channelId: 'channel',
  threadRootId: 'root',
  body: '🙂 @ALICE\r\n  Saved  ',
  nonce: ' nonce ',
  authorUserId: 'current-actor',
  authorType: 'HUMAN',
  createdAt: 100,
  deletedAt: null,
  mentions: [{ start: 3, end: 9, userId: 'alice-id', username: 'alice' }],
};
const page = {
  project: { id: 'p', slug: 'project', name: 'Project' },
  channel: { id: 'channel', name: 'general' },
  viewerRole: 'CONTRIBUTOR',
  root: { ...message, id: 'root', threadRootId: null },
  replies: [message],
  summary: { rootMessageId: 'root', replyCount: 1, lastReplyAt: 100, viewerSubscribed: false },
  canReply: true,
  canReact: true,
  canSubscribe: true,
  reactionStates: [],
  arrivalCeiling: 42,
  hasOlder: true,
  olderCursor: 'older',
  hasNewer: false,
  newerCursor: 'newer',
};
function fixture() {
  const methods = {
    readMessageThread: vi.fn().mockResolvedValue(page),
    postThreadReply: vi.fn().mockResolvedValue(message),
    getScopedChannel: vi.fn(),
    readChannelHistory: vi.fn(),
    readChannelConversation: vi.fn(),
    setThreadSubscription: vi.fn(),
    advanceChannelRead: vi.fn(),
    markNotificationRead: vi.fn(),
    archiveNotifications: vi.fn(),
  };
  const saveApp = vi.fn(async (_app: AppContract) => {});
  const app = methods as unknown as AppContract;
  return { ...methods, saveApp, app, ctx: { app, actorId: 'current-actor', saveApp } };
}

describe('MCP thread transport', () => {
  it('advertises only the accepted arguments and distinguishes read from idempotent reply', () => {
    const read = TANDUNA_MCP_TOOLS.find((tool) => tool.name === readName)!;
    const post = TANDUNA_MCP_TOOLS.find((tool) => tool.name === postName)!;
    expect(read.inputSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['projectSlug', 'threadId'],
    });
    expect(Object.keys(read.inputSchema.properties as object)).toEqual([
      'projectSlug',
      'threadId',
      'limit',
      'before',
      'after',
      'focus',
    ]);
    expect(read.inputSchema.properties).toMatchObject({
      projectSlug: { maxLength: 200 },
      threadId: { maxLength: 300 },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
      before: { maxLength: 2048 },
      after: { maxLength: 2048 },
      focus: { maxLength: 300 },
    });
    expect(read.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(post.inputSchema).toMatchObject({
      additionalProperties: false,
      required: ['projectSlug', 'threadId', 'body', 'nonce'],
    });
    expect(Object.keys(post.inputSchema.properties as object)).toEqual([
      'projectSlug',
      'threadId',
      'body',
      'nonce',
    ]);
    const body = (post.inputSchema.properties as Record<string, object>).body!;
    expect(body).toMatchObject({ type: 'string' });
    expect(body).not.toHaveProperty('minLength');
    expect(body).not.toHaveProperty('maxLength');
    expect(post.inputSchema.properties).toMatchObject({ nonce: { minLength: 1, maxLength: 200 } });
    expect(post.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it.each([
    {},
    { limit: 1 },
    { limit: 100, before: ' older ' },
    { after: 'newer' },
    { focus: 'reply' },
  ])('passes only supplied navigation and the current actor: %j', async (query) => {
    const f = fixture();
    const result = await callTandunaMcpTool(readName, { ...scope, ...query }, f.ctx);
    expect(result?.isError).toBe(false);
    expect(result?.structuredContent).toBe(page);
    expect(JSON.parse(result!.content[0]!.text)).toEqual(page);
    expect(f.readMessageThread).toHaveBeenCalledExactlyOnceWith(
      'project',
      'root',
      'current-actor',
      query,
    );
    for (const method of [
      f.saveApp,
      f.postThreadReply,
      f.getScopedChannel,
      f.readChannelHistory,
      f.readChannelConversation,
      f.setThreadSubscription,
      f.advanceChannelRead,
      f.markNotificationRead,
      f.archiveNotifications,
    ]) {
      expect(method).not.toHaveBeenCalled();
    }
  });

  it.each([
    { limit: null },
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: '1' },
    { limit: NaN },
    { before: null },
    { after: null },
    { focus: null },
    { before: '' },
    { after: ' ' },
    { before: 'x'.repeat(2049) },
    { after: 'x'.repeat(2049) },
    { focus: 'x'.repeat(301) },
    { before: 'x\0' },
    { after: 'x\0' },
    { focus: 'x\0' },
    { before: 'a', after: 'b' },
    { before: 'a', focus: 'b' },
    { after: 'a', focus: 'b' },
    { actorId: 'owner' },
    { userId: 'owner' },
    { role: 'OWNER' },
    { subscribe: true },
    { since: 1 },
    { revisitSince: 1 },
    { cursor: 'wrong-navigation' },
  ])('rejects invalid navigation or authority fields before reading: %j', async (extra) => {
    const f = fixture();
    expect((await callTandunaMcpTool(readName, { ...scope, ...extra }, f.ctx))?.isError).toBe(true);
    expect(f.readMessageThread).not.toHaveBeenCalled();
    expect(f.saveApp).not.toHaveBeenCalled();
  });

  it.each([readName, postName])(
    'validates exact scope and preserves its maximum-length bytes for %s',
    async (name) => {
      const valid = {
        ...scope,
        ...(name === postName ? { body: message.body, nonce: message.nonce } : {}),
      };
      for (const invalid of [
        null,
        [],
        'scope',
        { ...valid, projectSlug: null },
        { ...valid, threadId: null },
        { ...valid, projectSlug: ' ' },
        { ...valid, threadId: '' },
        { ...valid, projectSlug: 'x\0' },
        { ...valid, threadId: 'x\0' },
        { ...valid, projectSlug: 'x'.repeat(201) },
        { ...valid, threadId: 'x'.repeat(301) },
      ]) {
        const f = fixture();
        expect((await callTandunaMcpTool(name, invalid, f.ctx))?.isError).toBe(true);
        expect(f.readMessageThread).not.toHaveBeenCalled();
        expect(f.postThreadReply).not.toHaveBeenCalled();
        expect(f.saveApp).not.toHaveBeenCalled();
      }
      const f = fixture();
      const projectSlug = 'p'.repeat(200),
        threadId = 'r'.repeat(300);
      expect(
        (await callTandunaMcpTool(name, { ...valid, projectSlug, threadId }, f.ctx))?.isError,
      ).toBe(false);
      if (name === readName)
        expect(f.readMessageThread).toHaveBeenCalledExactlyOnceWith(
          projectSlug,
          threadId,
          'current-actor',
          {},
        );
      else
        expect(f.postThreadReply).toHaveBeenCalledExactlyOnceWith(
          'current-actor',
          projectSlug,
          threadId,
          message.body,
          message.nonce,
        );
    },
  );

  it.each(['', ' \r\n ', 'x'.repeat(10001), 'x\0y', message.body])(
    'delegates body content to confirmed-nonce handling without trimming',
    async (body) => {
      const f = fixture();
      const result = await callTandunaMcpTool(
        postName,
        { ...scope, body, nonce: message.nonce },
        f.ctx,
      );
      expect(result?.structuredContent).toEqual({ message });
      expect(f.postThreadReply).toHaveBeenCalledExactlyOnceWith(
        'current-actor',
        'project',
        'root',
        body,
        ' nonce ',
      );
      expect(f.saveApp).toHaveBeenCalledExactlyOnceWith(f.app);
      expect(f.getScopedChannel).not.toHaveBeenCalled();
      expect(f.readMessageThread).not.toHaveBeenCalled();
      expect(f.setThreadSubscription).not.toHaveBeenCalled();
    },
  );

  it.each([
    { body: undefined },
    { body: null },
    { body: 2 },
    { body: [] },
    { nonce: undefined },
    { nonce: null },
    { nonce: '' },
    { nonce: '  ' },
    { nonce: 'x\0' },
    { nonce: 'x'.repeat(201) },
    { actorId: 'owner' },
    { userId: 'owner' },
    { role: 'OWNER' },
    { subscribe: true },
    { recipientIds: ['owner'] },
    { mentions: message.mentions },
    { channelId: 'elsewhere' },
  ])('rejects malformed reply fields before writing: %j', async (extra) => {
    const f = fixture();
    expect(
      (
        await callTandunaMcpTool(
          postName,
          { ...scope, body: message.body, nonce: message.nonce, ...extra },
          f.ctx,
        )
      )?.isError,
    ).toBe(true);
    expect(f.postThreadReply).not.toHaveBeenCalled();
    expect(f.saveApp).not.toHaveBeenCalled();
  });

  it('waits for persistence before reporting a reply and redacts an uncertain save failure', async () => {
    const f = fixture();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.saveApp.mockImplementationOnce(async () => {
      entered();
      await gate;
    });
    let completed = false;
    const pending = callTandunaMcpTool(
      postName,
      { ...scope, body: message.body, nonce: message.nonce },
      f.ctx,
    ).then((result) => {
      completed = true;
      return result;
    });
    await started;
    expect(completed).toBe(false);
    release();
    expect((await pending)?.isError).toBe(false);
    f.saveApp.mockRejectedValueOnce(new Error('private storage location'));
    const failed = await callTandunaMcpTool(
      postName,
      { ...scope, body: message.body, nonce: message.nonce },
      f.ctx,
    );
    expect(failed?.isError).toBe(true);
    expect(failed?.structuredContent).toMatchObject({ error: { code: 'OUTCOME_UNKNOWN' } });
    expect(JSON.stringify(failed)).not.toContain('private storage');
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'] as const)(
    'preserves ordinary redacted %s errors for both tools',
    async (code) => {
      for (const name of [readName, postName]) {
        const f = fixture();
        f.readMessageThread.mockRejectedValue(new DomainError(code, 'private root details'));
        f.postThreadReply.mockRejectedValue(new DomainError(code, 'private root details'));
        const result = await callTandunaMcpTool(
          name,
          name === readName ? scope : { ...scope, body: 'Reply', nonce: 'n' },
          f.ctx,
        );
        expect(result?.isError).toBe(true);
        expect(result?.content[0]?.text).toBe(
          `${code}: The requested project or item is unavailable to this Tanduna user.`,
        );
        expect(f.saveApp).not.toHaveBeenCalled();
      }
    },
  );
});
