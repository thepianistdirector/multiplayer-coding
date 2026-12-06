import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  MultiplayerApp,
  createFileBackedApp,
  persistDatabase,
  type AppContract,
  type InboxPage,
  type Message,
  type MessageThreadPage,
  type Project,
  type User,
} from '@multiplayer/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from '../../../packages/server/tests/pg/harness';
import type { TestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import type { McpToolResult } from '../lib/mcp-tools';

// The actor resolver is an explicit local fixture, not hosted bearer/client authentication.
for (const backend of ['file', 'PostgreSQL'] as const) {
  describe.skipIf(backend === 'PostgreSQL' && !PG_ENABLED)(
    `MCP conversation composition: ${backend}`,
    () => {
      let harness: PgHarness | undefined;
      let app: TestApp, project: Project, channel: string, root: Message;
      let directory: string | undefined, file: string | undefined;
      let users: Map<string, User>;
      const saveApp = vi.fn(async (_app: AppContract) => {});

      beforeAll(async () => {
        if (backend === 'PostgreSQL') harness = await openPgHarness();
      }, 60000);
      afterAll(async () => {
        await harness?.close();
      });
      beforeEach(async () => {
        saveApp.mockReset();
        if (harness) {
          await resetHarness(harness);
          app = harness.app;
        } else app = new MultiplayerApp();
        users = new Map();
        for (const id of ['owner', 'alice', 'bob', 'outsider']) {
          users.set(
            id,
            await app.createSeedUser({
              id,
              username: id,
              email: `${id}@mcp-conversations.invalid`,
              displayName: id,
              password: 'mcp-conversation-password',
            }),
          );
        }
        project = await app.createSeedProject('owner', projectInput('mcp-conversations'));
        channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
        for (const id of ['alice', 'bob']) await app.joinCommunity(id, project.id);
        root = await app.postMessage('owner', channel, 'Root @alice', 'root-nonce');
        if (app instanceof MultiplayerApp) {
          directory = await mkdtemp(path.join(tmpdir(), 'mcp-conversations-'));
          file = path.join(directory, 'app.json');
          await persistDatabase(app.db, file);
          app = await createFileBackedApp(file);
        }
        saveApp.mockImplementation(async () => {
          if (app instanceof MultiplayerApp) await persistDatabase(app.db, file!);
        });
      });
      afterEach(async () => {
        if (directory) await rm(directory, { recursive: true, force: true });
        directory = undefined;
        file = undefined;
      });

      async function call(name: string, args: object, actorId = 'owner'): Promise<McpToolResult> {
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
              id: 'conversation',
              method: 'tools/call',
              params: { name, arguments: args },
            }),
          }),
        );
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body).toMatchObject({ jsonrpc: '2.0', id: 'conversation' });
        expect(body.error).toBeUndefined();
        return body.result;
      }
      async function success<T>(name: string, args: object, actorId = 'owner'): Promise<T> {
        const result = await call(name, args, actorId);
        expect(result.isError, result.content[0]?.text).toBe(false);
        expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);
        return result.structuredContent as T;
      }
      const thread = (query = {}, actor = 'owner', threadId = root.id) =>
        success<MessageThreadPage>(
          'tanduna.threads.read',
          { projectSlug: project.slug, threadId, ...query },
          actor,
        );
      const inbox = (actor = 'alice', query = {}) =>
        success<InboxPage>('tanduna.inbox.list', query, actor);
      const post = (body: string, nonce: string, actor = 'owner', threadId = root.id) =>
        success<{ message: Message }>(
          'tanduna.threads.post_reply',
          { projectSlug: project.slug, threadId, body, nonce },
          actor,
        );
      async function state() {
        if (app instanceof MultiplayerApp)
          return structuredClone({
            messages: app.db.messages,
            mentions: app.db.messageMentions,
            notifications: app.db.notifications,
            subscriptions: app.db.threadSubscriptions,
            read: app.db.channelReadStates,
            arrivals: app.db.messageArrivalPositions,
            counters: app.db.projectMessageCounters,
          });
        const result: unknown[] = [];
        for (const table of [
          'messages',
          'message_mentions',
          'notifications',
          'thread_subscriptions',
          'channel_read_states',
          'project_message_counters',
        ]) {
          result.push(
            (
              await harness!.owner.query(
                `SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`,
              )
            ).rows,
          );
        }
        return result;
      }
      async function setTime(ids: string[], at: number) {
        if (app instanceof MultiplayerApp) {
          for (const message of app.db.messages)
            if (ids.includes(message.id)) message.createdAt = at;
        } else
          await harness!.owner.query('UPDATE messages SET created_at=$1 WHERE id=ANY($2::text[])', [
            at,
            ids,
          ]);
      }
      async function softDelete(id: string) {
        if (app instanceof MultiplayerApp)
          app.db.messages.find((message) => message.id === id)!.deletedAt = 10;
        else await harness!.owner.query('UPDATE messages SET deleted_at=10 WHERE id=$1', [id]);
      }

      it('discovers roots, saves exact replies, follows saved Inbox targets, and recovers uncertain persistence once', async () => {
        const workspace = await success<{ channels: Array<{ id: string }> }>(
          'tanduna.projects.get',
          { projectSlug: project.slug },
        );
        expect(workspace.channels.map((row) => row.id)).toContain(channel);
        const history = await success<{ messages: Message[] }>('tanduna.channels.read', {
          projectSlug: project.slug,
          channelId: channel,
        });
        expect(history.messages.map((message) => message.id)).toEqual([root.id]);
        expect((await thread()).root.mentions).toEqual(root.mentions);
        expect((await thread()).summary).toMatchObject({ replyCount: 0, viewerSubscribed: false });
        await app.setThreadSubscription('alice', project.slug, root.id, true);
        await app.setThreadSubscription('bob', project.slug, root.id, true);
        const body = '🙂 @ALICE, @alice and @outsider\r\n  Exact text  ';
        const nonce = ' retained-reply ';
        const publish = vi.spyOn(app.adapters.realtime, 'publish');
        saveApp.mockRejectedValueOnce(new Error('simulated lost save response'));
        const uncertain = await call('tanduna.threads.post_reply', {
          projectSlug: project.slug,
          threadId: root.id,
          body,
          nonce,
        });
        expect(uncertain.isError).toBe(true);
        expect(uncertain.structuredContent).toMatchObject({ error: { code: 'OUTCOME_UNKNOWN' } });
        expect(uncertain.content[0]!.text).not.toContain('simulated');
        expect(
          publish.mock.calls.filter(([, event]) => event === 'message.reply.created'),
        ).toHaveLength(1);
        // File writer has committed durably before wrapper save fails; PostgreSQL has committed its transaction.
        if (app instanceof MultiplayerApp) app = await createFileBackedApp(file!);
        const retryPublish = vi.spyOn(app.adapters.realtime, 'publish').mockClear();
        const committed = await thread();
        expect(committed.summary.replyCount).toBe(1);
        expect(committed.replies).toHaveLength(1);
        const beforeRetry = await state();
        const original = (await post('', nonce)).message;
        expect(original).toMatchObject({
          id: committed.replies[0]!.id,
          body,
          nonce,
          threadRootId: root.id,
          authorUserId: 'owner',
        });
        expect(
          original.mentions?.map((mention) => [
            body.slice(mention.start, mention.end),
            mention.userId,
          ]),
        ).toEqual([
          ['@ALICE', 'alice'],
          ['@alice', 'alice'],
          ['@outsider', 'outsider'],
        ]);
        for (const retryBody of [body, 'different text', 'x'.repeat(10001), 'bad\0body']) {
          expect((await post(retryBody, nonce)).message).toEqual(original);
        }
        expect(await state()).toEqual(beforeRetry);
        expect(retryPublish).not.toHaveBeenCalled();
        const alice = await inbox('alice');
        const bob = await inbox('bob');
        const aliceReply = alice.items.filter(
          (item) => item.mentionMessageId === original.id || item.replyMessageId === original.id,
        );
        expect(aliceReply).toHaveLength(1);
        expect(aliceReply[0]).toMatchObject({
          category: 'MENTION',
          userId: 'alice',
          read: false,
          readAt: null,
          archivedAt: null,
        });
        expect(bob.items.filter((item) => item.replyMessageId === original.id)).toHaveLength(1);
        expect(bob.items.find((item) => item.replyMessageId === original.id)?.category).toBe(
          'REPLY',
        );
        expect((await inbox('outsider')).items).toEqual([]);
        expect((await inbox('owner')).items).toEqual([]);
        const target = new URL(aliceReply[0]!.targetUrl!, 'https://tanduna.test');
        expect(target.pathname).toBe(`/p/${project.slug}/threads/${root.id}`);
        expect(target.searchParams.get('reply')).toBe(original.id);
        expect(target.hash).toBe(`#message-${original.id}`);
        const focused = await thread({ focus: target.searchParams.get('reply')! }, 'alice');
        expect(focused.replies.map((reply) => reply.id)).toContain(original.id);
        expect(focused.replies.find((reply) => reply.id === original.id)?.mentions).toEqual(
          original.mentions,
        );
        expect(focused.summary.viewerSubscribed).toBe(true);
        expect((await thread()).summary.viewerSubscribed).toBe(false);
        const beforeReads = await state();
        saveApp.mockClear();
        await inbox('alice', { state: 'UNREAD', category: 'MENTION' });
        await thread({}, 'alice');
        expect(await state()).toEqual(beforeReads);
        expect(saveApp).not.toHaveBeenCalled();
      });

      it('rejects invalid new body content and every foreign nonce context without another row or arrival', async () => {
        const otherRoot = await app.postMessage('owner', channel, 'Other root', 'other-root');
        const saved = (await post('Saved reply', 'reply-nonce')).message;
        const before = await state();
        for (const [body, nonce] of [
          ['', 'blank'],
          [' \r\n', 'space'],
          ['x'.repeat(10001), 'oversized'],
          ['x\0y', 'nul'],
        ]) {
          const result = await call('tanduna.threads.post_reply', {
            projectSlug: project.slug,
            threadId: root.id,
            body,
            nonce,
          });
          expect(result.isError).toBe(true);
          expect(result.content[0]!.text).toContain('INVALID_INPUT');
        }
        for (const [threadId, nonce, actor] of [
          [root.id, 'root-nonce', 'owner'],
          [otherRoot.id, 'reply-nonce', 'owner'],
          [root.id, 'reply-nonce', 'alice'],
        ]) {
          const result = await call(
            'tanduna.threads.post_reply',
            { projectSlug: project.slug, threadId, body: 'Unwanted reply', nonce },
            actor,
          );
          expect(result.isError).toBe(true);
          expect(result.content[0]!.text).toContain('CONFLICT');
        }
        expect((await post('\0', 'reply-nonce')).message).toEqual(saved);
        expect(await state()).toEqual(before);
      });

      it('pages tied timestamps across more than 100 replies, preserving the cursor ceiling and fresh focus', async () => {
        const ids: string[] = [];
        for (let index = 0; index < 105; index++)
          ids.push(
            (
              await app.postThreadReply(
                'owner',
                project.slug,
                root.id,
                `Reply ${index}`,
                `page-${index}`,
              )
            ).id,
          );
        await setTime(ids, 1000);
        const expected = [...ids].sort();
        const latest = await thread();
        expect(latest.replies.map((reply) => reply.id)).toEqual(expected.slice(-25));
        const older = await thread({ before: latest.olderCursor, limit: 100 });
        expect(older.replies.map((reply) => reply.id)).toEqual(expected.slice(0, -25));
        const later = (await post('Later arrival', 'later')).message;
        await setTime([later.id], 2000);
        const newer = await thread({ after: older.newerCursor, limit: 100 });
        expect(newer.replies.map((reply) => reply.id)).toEqual(expected.slice(-25));
        expect(newer.arrivalCeiling).toBe(latest.arrivalCeiling);
        expect(new Set([...older.replies, ...newer.replies].map((reply) => reply.id)).size).toBe(
          105,
        );
        const fresh = await thread();
        expect(fresh.arrivalCeiling).toBeGreaterThan(latest.arrivalCeiling);
        expect(fresh.replies.map((reply) => reply.id)).toContain(later.id);
        const focused = await thread({ focus: expected[0], limit: 2 });
        expect(focused.replies.map((reply) => reply.id)).toContain(expected[0]);
        expect(focused.arrivalCeiling).toBe(fresh.arrivalCeiling);
        for (const page of [latest, older, newer, fresh, focused])
          expect(page.root.id).toBe(root.id);
        const otherRoot = await app.postMessage('owner', channel, 'Other', 'cursor-other-root');
        for (const args of [
          { threadId: otherRoot.id, before: latest.olderCursor },
          { threadId: root.id, focus: otherRoot.id },
          { threadId: ids[0] },
          { threadId: root.id, before: 'malformed' },
        ])
          expect(
            (await call('tanduna.threads.read', { projectSlug: project.slug, ...args })).isError,
          ).toBe(true);
        await softDelete(expected[0]!);
        expect(
          (
            await call('tanduna.threads.read', {
              projectSlug: project.slug,
              threadId: root.id,
              focus: expected[0],
            })
          ).isError,
        ).toBe(true);
      }, 45000);

      it('rechecks current membership, capability and hidden project scope on reads and confirmed retries', async () => {
        expect(await thread({}, 'outsider')).toMatchObject({
          canReply: false,
          canSubscribe: false,
        });
        const denied = await call(
          'tanduna.threads.post_reply',
          { projectSlug: project.slug, threadId: root.id, body: 'Denied', nonce: 'outsider' },
          'outsider',
        );
        expect(denied.isError).toBe(true);
        const privateProject = await app.createSeedProject(
          'owner',
          projectInput('private-mcp', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
        );
        const privateChannel = (await app.loadProjectWorkspace(privateProject.slug, 'owner'))
          .channels[0]!.id;
        const privateRoot = await app.postMessage(
          'owner',
          privateChannel,
          'PRIVATE CONTENT',
          'private-root',
        );
        for (const args of [
          { projectSlug: privateProject.slug, threadId: privateRoot.id },
          { projectSlug: 'missing-project', threadId: 'missing-root' },
          { projectSlug: project.slug, threadId: privateRoot.id },
        ]) {
          const result = await call('tanduna.threads.read', args, 'outsider');
          expect(result.isError).toBe(true);
          expect(result.content[0]!.text).toBe(
            'NOT_FOUND: The requested project or item is unavailable to this Tanduna user.',
          );
          expect(JSON.stringify(result)).not.toContain('PRIVATE CONTENT');
        }
        const saved = (await post('Reply before removal @bob', 'remove-retry', 'alice')).message;
        expect((await inbox('alice')).items.some((item) => item.mentionMessageId === root.id)).toBe(
          true,
        );
        const session = await app.signIn(
          'owner@mcp-conversations.invalid',
          'mcp-conversation-password',
        );
        await app.reauthenticate(session.token, 'mcp-conversation-password');
        await app.setMemberRole(session.token, project.id, 'alice', 'OBSERVER');
        expect((await thread({}, 'alice')).canReply).toBe(false);
        expect(
          (
            await call(
              'tanduna.threads.post_reply',
              {
                projectSlug: project.slug,
                threadId: root.id,
                body: '',
                nonce: saved.nonce,
              },
              'alice',
            )
          ).isError,
        ).toBe(true);
        await app.removeMember(session.token, project.id, 'alice');
        expect((await inbox('alice')).items).toEqual([]);
        expect((await thread({}, 'alice')).canReply).toBe(false);
        const retry = await call(
          'tanduna.threads.post_reply',
          { projectSlug: project.slug, threadId: root.id, body: '', nonce: saved.nonce },
          'alice',
        );
        expect(retry.isError).toBe(true);
        expect(retry.structuredContent).toMatchObject({ error: { code: 'FORBIDDEN' } });
        const before = await state();
        expect((await call('tanduna.inbox.list', { userId: 'bob' }, 'alice')).isError).toBe(true);
        expect(await state()).toEqual(before);
        await softDelete(root.id);
        expect(
          (await inbox('bob')).items.filter((item) => item.mentionMessageId === saved.id),
        ).toEqual([]);
        expect(
          (await call('tanduna.threads.read', { projectSlug: project.slug, threadId: root.id }))
            .isError,
        ).toBe(true);
      });

      it('pages only the current actor’s Inbox with exact filters and keeps reads separate from triage', async () => {
        const replies: Message[] = [];
        for (let index = 0; index < 4; index++)
          replies.push((await post(`@alice Notice ${index}`, `notice-${index}`)).message);
        const initial = await inbox('alice', { category: 'MENTION', limit: 2 });
        expect(initial.items).toHaveLength(2);
        expect(initial.nextCursor).not.toBeNull();
        const next = await inbox('alice', {
          category: 'MENTION',
          limit: 2,
          cursor: initial.nextCursor,
        });
        expect(next.items).toHaveLength(2);
        const last = await inbox('alice', {
          category: 'MENTION',
          limit: 2,
          cursor: next.nextCursor,
        });
        expect(last.items).toHaveLength(1);
        expect(last.nextCursor).toBeNull();
        expect(
          new Set([...initial.items, ...next.items, ...last.items].map((item) => item.id)).size,
        ).toBe(5);
        expect(
          (await inbox('bob', { category: 'MENTION', cursor: initial.nextCursor })).items,
        ).toEqual([]);
        expect((await call('tanduna.inbox.list', { cursor: 'malformed' }, 'alice')).isError).toBe(
          true,
        );
        const readId = initial.items[0]!.id,
          archivedId = initial.items[1]!.id;
        await app.markNotificationRead('alice', readId, true);
        await app.archiveNotifications('alice', [archivedId]);
        expect((await inbox('alice', { state: 'READ' })).items.map((item) => item.id)).toEqual([
          readId,
        ]);
        expect((await inbox('alice', { state: 'ARCHIVED' })).items.map((item) => item.id)).toEqual([
          archivedId,
        ]);
        expect((await inbox('alice', { state: 'UNREAD' })).items).toHaveLength(3);
        expect((await inbox('alice')).items).toHaveLength(4);
        await softDelete(replies[0]!.id);
        expect(
          (await inbox('alice')).items.some((item) => item.mentionMessageId === replies[0]!.id),
        ).toBe(false);
        expect(
          (await thread({ focus: replies[1]!.id }, 'alice')).replies.map((reply) => reply.id),
        ).toContain(replies[1]!.id);
      });
    },
  );
}
