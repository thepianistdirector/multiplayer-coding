import { MultiplayerApp, type AppContract, type InboxPage, type User } from '@multiplayer/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from '../../../packages/server/tests/pg/harness';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import type { McpToolResult } from '../lib/mcp-tools';

// The actor resolver is an explicit local fixture, not hosted bearer/client authentication.
for (const backend of ['file', 'PostgreSQL'] as const) {
  describe.skipIf(backend === 'PostgreSQL' && !PG_ENABLED)(`MCP Inbox: ${backend}`, () => {
    let harness: PgHarness | undefined;
    let app: AppContract;
    const users = new Map<string, User>();
    const saveApp = vi.fn(async (_app: AppContract) => {});

    beforeAll(async () => {
      if (backend === 'PostgreSQL') {
        harness = await openPgHarness();
        await resetHarness(harness);
        app = harness.app;
      } else app = new MultiplayerApp();
      for (const id of ['owner', 'alice', 'bob']) {
        users.set(
          id,
          await app.createSeedUser({
            id,
            username: id,
            email: `${id}@mcp-inbox.invalid`,
            displayName: id,
            password: 'mcp-inbox-password',
          }),
        );
      }
      // Both backends save a notice for an invitation, so five projects give alice five.
      for (let index = 0; index < 5; index++) {
        const project = await app.createSeedProject('owner', projectInput(`mcp-inbox-${index}`));
        await app.inviteToProject('owner', project.id, 'alice@mcp-inbox.invalid', 'MEMBER');
      }
    }, 60000);
    afterAll(async () => {
      await harness?.close();
    });

    async function call(name: string, args: object, actorId: string): Promise<McpToolResult> {
      const { POST } = createTandunaMcpHandlers({
        getApp: async () => app,
        saveApp,
        resolveActor: async () => users.get(actorId) ?? null,
      });
      const response = await POST(
        new Request('https://tanduna.test/api/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 'inbox',
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        }),
      );
      expect(response.status).toBe(200);
      return (await response.json()).result;
    }
    async function inbox(actorId: string, query = {}): Promise<InboxPage> {
      const result = await call('tanduna.inbox.list', query, actorId);
      expect(result.isError, result.content[0]?.text).toBe(false);
      expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);
      return result.structuredContent as unknown as InboxPage;
    }

    it('pages only the current actor’s Inbox with exact filters and keeps reads separate from triage', async () => {
      const filter = { limit: 2 };
      const first = await inbox('alice', filter);
      expect(first.items).toHaveLength(2);
      expect(first.nextCursor).not.toBeNull();
      const second = await inbox('alice', { ...filter, cursor: first.nextCursor });
      expect(second.items).toHaveLength(2);
      const last = await inbox('alice', { ...filter, cursor: second.nextCursor });
      expect(last.items).toHaveLength(1);
      expect(last.nextCursor).toBeNull();
      const all = [...first.items, ...second.items, ...last.items];
      expect(new Set(all.map((item) => item.id)).size).toBe(5);
      expect((await inbox('bob', { cursor: first.nextCursor })).items).toEqual(
        [],
      );
      expect((await call('tanduna.inbox.list', { cursor: 'malformed' }, 'alice')).isError).toBe(
        true,
      );

      // Nothing saves a categorised notice today, so give two rows one to prove the filter is exact.
      const tagged = [all[1]!.id, all[3]!.id].sort();
      if (harness)
        await harness.owner.query("UPDATE notifications SET category = 'TASK' WHERE id = ANY($1)", [
          tagged,
        ]);
      else
        for (const row of (app as MultiplayerApp).db.notifications)
          if (tagged.includes(row.id)) row.category = 'TASK';
      const filtered = await inbox('alice', { category: 'TASK' });
      expect(filtered.items.map((item) => item.id).sort()).toEqual(tagged);

      const readId = first.items[0]!.id;
      const archivedId = first.items[1]!.id;
      await app.markNotificationRead('alice', readId, true);
      await app.archiveNotifications('alice', [archivedId]);
      const ids = async (state: string) =>
        (await inbox('alice', { state })).items.map((item) => item.id);
      expect(await ids('READ')).toEqual([readId]);
      expect(await ids('ARCHIVED')).toEqual([archivedId]);
      expect(await ids('UNREAD')).toHaveLength(3);
      expect((await inbox('alice')).items).toHaveLength(4);
      expect(saveApp).not.toHaveBeenCalled();
    });
  });
}
