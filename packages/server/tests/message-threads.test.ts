import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { MultiplayerApp } from '../src/app.js';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';
import {
  registerTaskPublicationPersistence,
  withSerializedFilePersistence,
} from '../src/task-publication-file-persistence.js';
import { channelHistoryCursor } from '../src/channel-history.js';
import { conversationCursor } from '../src/channel-conversation.js';
import type { AppDatabase, Message, Project } from '../src/models.js';
import type { MessageThreadQuery } from '../src/message-threads.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
const password = 'threads-fixture-password';
afterAll(async () => {
  await ownerTestPool()?.end();
});
describe('scoped threads and explicit subscriptions', () => {
  let app: TestApp, project: Project, channel: string, other: string, root: Message;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'observer', 'other', 'outsider'])
      await app.createSeedUser({
        id,
        email: id + '@threads.invalid',
        username: 'threads_' + id,
        displayName: id,
        password,
      });
    project = await app.createSeedProject('owner', {
      slug: 'threads',
      name: 'Threads',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const workspace = await app.loadProjectWorkspace(project.slug, 'owner');
    channel = workspace.channels[0]!.id;
    other = workspace.channels[1]!.id;
    for (const id of ['member', 'other']) await app.joinCommunity(id, project.id);
    const invite = await app.inviteToProject(
      'owner',
      project.id,
      'observer@threads.invalid',
      'OBSERVER',
    );
    await app.acceptInvite('observer', invite.token);
    root = await app.postMessage('owner', channel, 'Root\n\ncontext', 'root');
  });
  const read = (actor: string | null = 'member', query?: MessageThreadQuery) =>
    app.readMessageThread(project.slug, root.id, actor, query);
  const reply = (body = 'Reply', nonce = body, actor = 'member') =>
    app.postThreadReply(actor, project.slug, root.id, body, nonce);
  const subscribe = (actor = 'other', active = true) =>
    app.setThreadSubscription(actor, project.slug, root.id, active);
  async function softDelete(id: string) {
    if (app instanceof MultiplayerApp) app.db.messages.find((m) => m.id === id)!.deletedAt = 10;
    else await ownerTestPool()!.query('UPDATE messages SET deleted_at=10 WHERE id=$1', [id]);
  }
  async function time(ids: string[], at: number) {
    if (app instanceof MultiplayerApp) {
      for (const m of app.db.messages) if (ids.includes(m.id)) m.createdAt = at;
    } else
      await ownerTestPool()!.query('UPDATE messages SET created_at=$1 WHERE id=ANY($2::text[])', [
        at,
        ids,
      ]);
  }
  async function visibility(value: 'PRIVATE' | 'PUBLIC') {
    if (app instanceof MultiplayerApp)
      app.db.projects.find((p) => p.id === project.id)!.visibility = value;
    else
      await ownerTestPool()!.query('UPDATE projects SET visibility=$1 WHERE id=$2', [
        value,
        project.id,
      ]);
  }
  it('returns confirmed root context and read-only browsing never subscribes', async () => {
    for (const viewer of [null, 'outsider', 'member', 'owner', 'observer']) {
      const page = await read(viewer);
      expect(page.root).toMatchObject({ id: root.id, body: 'Root\n\ncontext' });
      expect(page.replies).toEqual([]);
      expect(page.summary).toEqual({
        rootMessageId: root.id,
        replyCount: 0,
        lastReplyAt: null,
        viewerSubscribed: false,
      });
      expect(page.canReply).toBe(viewer === 'member' || viewer === 'owner');
      expect(page.canSubscribe).toBe(['member', 'owner', 'observer'].includes(viewer ?? ''));
      expect(page.reactionStates.map((r) => r.messageId)).toEqual([root.id]);
      expect(page.olderCursor).toBeNull();
      expect(page.newerCursor).toBeNull();
    }
    await reply();
    expect((await read('owner')).summary.viewerSubscribed).toBe(false);
    expect((await read('member')).summary.viewerSubscribed).toBe(false);
    expect(await app.queryInbox('owner', { category: 'REPLY' })).toEqual({
      items: [],
      nextCursor: null,
    });
  });
  it('keeps every channel body reader, cursor anchor and selected summary root-only', async () => {
    const r = await reply('  Exact\n\nreply  ');
    expect(r).toMatchObject({ threadRootId: root.id, body: '  Exact\n\nreply  ' });
    const history = await app.readChannelHistory(project.slug, channel, 'member');
    expect(history.messages.map((m) => m.id)).toEqual([root.id]);
    expect(history.threadSummaries).toEqual([
      { rootMessageId: root.id, replyCount: 1, lastReplyAt: r.createdAt, viewerSubscribed: false },
    ]);
    expect(history.hasOlder).toBe(false);
    expect(history.hasNewer).toBe(false);
    expect(
      (await app.getScopedChannel(project.slug, channel, 'member')).messages.map((m) => m.id),
    ).toEqual([root.id]);
    expect(
      (await app.readChannelConversation(project.slug, channel, 'member')).messages.map(
        (m) => m.id,
      ),
    ).toEqual([root.id]);
    await expect(
      app.readChannelHistory(project.slug, channel, 'member', {
        before: channelHistoryCursor(channel, history.arrivalCeiling, r),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      app.readChannelConversation(project.slug, channel, 'member', {
        after: conversationCursor(channel, r),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('fan-out is explicit, generic, excludes author and is exactly once across concurrent nonce retries', async () => {
    await subscribe();
    await subscribe('observer');
    await subscribe('member');
    await subscribe();
    const replies = await Promise.all(
      Array.from({ length: 7 }, () => reply('Private original', 'retry')),
    );
    expect(new Set(replies.map((r) => r.id)).size).toBe(1);
    expect(await reply('Changed retry body', 'retry')).toEqual(replies[0]);
    expect(await reply('', 'retry')).toEqual(replies[0]);
    expect(await reply('unstorable\0retry', 'retry')).toEqual(replies[0]);
    await subscribe('owner');
    await reply('Retry after new subscriber', 'retry');
    for (const actor of ['other', 'observer']) {
      const inbox = await app.queryInbox(actor, { category: 'REPLY' });
      expect(inbox.items).toHaveLength(1);
      expect(inbox.items[0]).toMatchObject({
        replyMessageId: replies[0]!.id,
        body: 'A thread you follow has a new reply.',
        targetUrl: `/p/threads/threads/${root.id}?reply=${replies[0]!.id}#message-${replies[0]!.id}`,
      });
      expect(JSON.stringify(inbox)).not.toContain('Private original');
      await app.markNotificationRead(actor, inbox.items[0]!.id, true);
      await app.archiveNotifications(actor, [inbox.items[0]!.id]);
      await reply('Retry must not reset triage', 'retry');
      const archived = await app.queryInbox(actor, { state: 'ARCHIVED', category: 'REPLY' });
      expect(archived.items[0]).toMatchObject({ read: true });
      expect(archived.items[0]!.archivedAt).not.toBeNull();
    }
    for (const actor of ['member', 'owner'])
      expect((await app.queryInbox(actor, { category: 'REPLY' })).items).toEqual([]);
    expect((await read()).summary.replyCount).toBe(1);
  });
  it('rejects channel-wide nonce collisions across actors and every root/reply context', async () => {
    const second = await app.postMessage('owner', channel, 'Second root', 'second-root');
    const marker = { code: 'CONFLICT', details: { kind: 'THREAD_NONCE_SCOPE' } };
    await expect(reply('Wrong', 'root', 'owner')).rejects.toMatchObject(marker);
    await reply('First', 'reply-nonce');
    await expect(
      app.postMessage('member', channel, 'Wrong root post', 'reply-nonce'),
    ).rejects.toMatchObject(marker);
    await expect(
      app.postThreadReply('member', project.slug, second.id, 'Wrong thread', 'reply-nonce'),
    ).rejects.toMatchObject(marker);
    await expect(reply('Wrong actor', 'reply-nonce', 'other')).rejects.toMatchObject(marker);
    await expect(
      app.postMessage('member', channel, 'Wrong root actor', 'root'),
    ).rejects.toMatchObject(marker);
    await softDelete(root.id);
    await expect(
      app.postMessage('member', channel, 'Hidden reply collision', 'reply-nonce'),
    ).rejects.toMatchObject(marker);
  });
  it('allows readable observers to subscribe while membership, capability and username gate replies', async () => {
    expect((await subscribe('observer')).viewerSubscribed).toBe(true);
    await expect(reply('No write', 'observer', 'observer')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(subscribe('outsider')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(reply('No membership', 'outsider', 'outsider')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    if (app instanceof MultiplayerApp)
      app.db.users.find((u) => u.id === 'member')!.usernameClaimedAt = null;
    else
      await ownerTestPool()!.query("UPDATE users SET username_claimed_at=NULL WHERE id='member'");
    expect((await read()).canReply).toBe(false);
    await expect(reply()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await subscribe('member')).viewerSubscribed).toBe(true);
  });
  it('keeps reactions available to unclaimed members independently of reply eligibility', async () => {
    const target = await reply('Existing reply', 'unclaimed-reaction-target', 'owner');
    if (app instanceof MultiplayerApp)
      app.db.users.find((user) => user.id === 'member')!.usernameClaimedAt = null;
    else
      await ownerTestPool()!.query("UPDATE users SET username_claimed_at=NULL WHERE id='member'");
    expect(await read('member')).toMatchObject({
      canReply: false,
      canReact: true,
      canSubscribe: true,
    });
    expect((await app.readChannelHistory(project.slug, channel, 'member')).canReact).toBe(true);
    await expect(reply('Still cannot reply', 'unclaimed-reply')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    for (const messageId of [root.id, target.id]) {
      const state = await app.setMessageReaction(
        'member',
        project.slug,
        channel,
        messageId,
        'like',
        true,
      );
      expect(state.reactions.find((reaction) => reaction.key === 'like')).toEqual({
        key: 'like',
        count: 1,
        viewerReacted: true,
      });
    }
    const updated = await read('member');
    for (const messageId of [root.id, target.id])
      expect(
        updated.reactionStates
          .find((state) => state.messageId === messageId)
          ?.reactions.find((reaction) => reaction.key === 'like'),
      ).toEqual({ key: 'like', count: 1, viewerReacted: true });
    for (const viewer of ['observer', 'outsider']) {
      expect(await read(viewer)).toMatchObject({
        canReply: false,
        canReact: false,
        canSubscribe: viewer === 'observer',
      });
      await expect(
        app.setMessageReaction(viewer, project.slug, channel, target.id, 'like', true),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await read(null)).toMatchObject({
      canReply: false,
      canReact: false,
      canSubscribe: false,
    });
  });
  it('requires current project membership even when organization roles grant channel.write', async () => {
    const org = await app.createOrganization('owner', { name: 'Thread org', slug: 'thread-org' });
    if (app instanceof MultiplayerApp) {
      app.db.projects.find((p) => p.id === project.id)!.organizationId = org.id;
      app.db.projectMembers.find((m) => m.projectId === project.id && m.userId === 'member')!.role =
        'OBSERVER';
    } else {
      await ownerTestPool()!.query('UPDATE projects SET organization_id=$1 WHERE id=$2', [
        org.id,
        project.id,
      ]);
      await ownerTestPool()!.query(
        "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id='member'",
        [project.id],
      );
    }
    for (const orgRole of ['ORG_GUEST', 'ORG_MEMBER', 'ORG_ADMIN'] as const) {
      if (app instanceof MultiplayerApp) {
        app.db.organizationMembers = app.db.organizationMembers.filter(
          (m) => m.userId !== 'member' && m.userId !== 'outsider',
        );
        app.db.organizationMembers.push(
          { organizationId: org.id, userId: 'member', role: orgRole },
          { organizationId: org.id, userId: 'outsider', role: orgRole },
        );
      } else {
        await ownerTestPool()!.query(
          "DELETE FROM org_members WHERE user_id IN ('member','outsider')",
        );
        await ownerTestPool()!.query(
          "INSERT INTO org_members(organization_id,user_id,role) VALUES($1,'member',$2),($1,'outsider',$2)",
          [org.id, orgRole],
        );
      }
      const allowed = orgRole !== 'ORG_GUEST';
      expect((await read()).canReply).toBe(allowed);
      if (allowed)
        expect(await reply('Organization reply', orgRole)).toMatchObject({ threadRootId: root.id });
      else await expect(reply('No write', orgRole)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect((await read('outsider')).canReply).toBe(false);
      await expect(reply('No membership', 'outsider-' + orgRole, 'outsider')).rejects.toMatchObject(
        { code: 'FORBIDDEN' },
      );
      await expect(subscribe('outsider')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    await visibility('PRIVATE');
    await expect(read('outsider')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.getScopedChannel(project.slug, channel, 'outsider')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
  it('bounds 100 replies plus root reactions and focuses a notification outside latest25', async () => {
    const rows: Message[] = [];
    for (let i = 0; i < 106; i++) rows.push(await reply('row ' + i));
    for (let i = 0; i < rows.length; i++) await time([rows[i]!.id], 1000 + i);
    const latest = await read();
    expect(latest.replies).toHaveLength(25);
    expect(latest.replies.map((r) => r.id)).not.toContain(rows[0]!.id);
    const hundred = await read('member', { limit: 100 });
    expect(hundred.replies).toHaveLength(100);
    expect(hundred.reactionStates).toHaveLength(101);
    expect(hundred.summary.replyCount).toBe(106);
    await app.setMessageReaction('other', project.slug, channel, rows[0]!.id, 'heart', true);
    const focus = await read('other', { focus: rows[0]!.id, limit: 3 });
    expect(focus.replies.map((r) => r.id)).toEqual(rows.slice(0, 3).map((r) => r.id));
    expect(focus.hasOlder).toBe(false);
    expect(focus.hasNewer).toBe(true);
    expect(
      focus.reactionStates
        .find((r) => r.messageId === rows[0]!.id)!
        .reactions.find((r) => r.key === 'heart'),
    ).toEqual({ key: 'heart', count: 1, viewerReacted: true });
    expect(
      (await read('other', { after: focus.newerCursor!, limit: 3 })).replies.map((r) => r.id),
    ).toEqual(rows.slice(3, 6).map((r) => r.id));
  });
  it('traverses equal-time pages in both directions with fixed arrival cohort and tombstone anchors', async () => {
    const rows: Message[] = [];
    for (let i = 0; i < 17; i++) rows.push(await reply('tied ' + i));
    await time(
      rows.map((r) => r.id),
      1000,
    );
    rows.sort((a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)));
    let page = await read('member', { limit: 4 });
    const first = page;
    let seen = page.replies.map((r) => r.id);
    const late = await reply('late');
    await time([late.id], 500);
    while (page.hasOlder) {
      page = await read('member', { before: page.olderCursor!, limit: 4 });
      expect(page.arrivalCeiling).toBe(first.arrivalCeiling);
      seen = [...page.replies.map((r) => r.id), ...seen];
    }
    expect(seen).toEqual(rows.map((r) => r.id));
    seen = page.replies.map((r) => r.id);
    while (page.hasNewer) {
      page = await read('member', { after: page.newerCursor!, limit: 4 });
      seen.push(...page.replies.map((r) => r.id));
    }
    expect(seen).toEqual(rows.map((r) => r.id));
    expect(seen).not.toContain(late.id);
    const anchor = first.replies[0]!;
    await softDelete(anchor.id);
    const older = await read('member', { before: first.olderCursor!, limit: 100 });
    expect(older.replies.map((r) => r.id)).not.toContain(anchor.id);
  });
  it('keeps channel unread and acknowledgement root-only while threads preserve the watermark', async () => {
    await app.advanceChannelRead('member', project.slug, channel, root.id);
    const before = (await app.readChannelHistory(project.slug, channel, 'member')).readState!;
    expect(before.unreadCount).toBe(0);
    await subscribe('member');
    const replyFromOther = await reply('Only inbox', 'inbox-only', 'other');
    await reply('My reply', 'my-reply');
    await read('member', { focus: replyFromOther.id });
    await subscribe('member', false);
    const after = (await app.readChannelHistory(project.slug, channel, 'member')).readState!;
    expect(after).toMatchObject({
      readThrough: before.readThrough,
      unreadCount: 0,
      firstUnreadMessageId: null,
    });
    expect(after.observedArrivalCeiling).toBe(before.observedArrivalCeiling + 2);
    expect((await app.queryInbox('member', { category: 'REPLY' })).items).toHaveLength(1);
    await expect(
      app.advanceChannelRead('member', project.slug, channel, replyFromOther.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await app.joinCommunity('outsider', project.id);
    const next = await app.postMessage('owner', channel, 'Unread root', 'unread-root');
    await reply('Another reply', 'another-reply', 'other');
    for (const viewer of ['member', 'outsider']) {
      const unread = await app.readChannelHistory(project.slug, channel, viewer, {
        focus: 'unread',
      });
      expect(unread.readState).toMatchObject({ unreadCount: 1, firstUnreadMessageId: next.id });
      expect(unread.messages[0]!.id).toBe(next.id);
      expect(
        (await app.listChannelUnread(project.slug, viewer)).channels.find(
          (c) => c.channel.id === channel,
        )!.readState!.unreadCount,
      ).toBe(1);
    }
    expect(
      (await app.readChannelHistory(project.slug, channel, 'member')).readState!.readThrough,
    ).toBe(before.readThrough);
  });
  it('rejects malformed, foreign, nested, deleted and mismatched focus/root scopes', async () => {
    const r = await reply();
    const foreign = await app.postMessage('owner', other, 'Elsewhere', 'elsewhere');
    await expect(app.readMessageThread(project.slug, r.id, 'member')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      app.postThreadReply('member', project.slug, r.id, 'Nested', 'nested'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (const focus of [root.id, foreign.id, 'missing'])
      await expect(read('member', { focus })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (const query of [
      null,
      [],
      false,
      { limit: 0 },
      { limit: 101 },
      { limit: null },
      { after: 'x' },
      { focus: r.id, before: 'x' },
      { focus: '' },
      { extra: 1 },
    ])
      await expect(read('member', query as MessageThreadQuery)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    for (const body of ['', '  ', 'x'.repeat(10001), 'has\0nul'])
      await expect(reply(body, 'invalid')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const second = await app.postMessage('owner', channel, 'Second', 'second');
    await reply('another');
    const page = await read('member', { limit: 1 });
    await expect(
      app.readMessageThread(project.slug, second.id, 'member', { before: page.olderCursor! }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await softDelete(r.id);
    await expect(read('member', { focus: r.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('current-access inbox filters survive private access revocation, removal/rejoin does not revive subscription', async () => {
    await subscribe();
    await reply();
    const notification = (await app.queryInbox('other', { category: 'REPLY' })).items[0]!;
    await visibility('PRIVATE');
    const session = await app.signIn('other@threads.invalid', password);
    await app.removeMember(session.token, project.id, 'other');
    await expect(read('other')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.inbox('other')).map((n) => n.id)).not.toContain(notification.id);
    expect((await app.queryInbox('other', { category: 'REPLY' })).items).toEqual([]);
    await expect(app.markNotificationRead('other', notification.id, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await app.archiveNotifications('other', [notification.id])).toEqual([]);
    await visibility('PUBLIC');
    await app.joinCommunity('other', project.id);
    expect((await read('other')).summary.viewerSubscribed).toBe(false);
    await reply('No revived subscription');
    expect((await app.queryInbox('other', { category: 'REPLY' })).items).toHaveLength(1);
  });
  it('deleted roots uniformly hide replies, inbox targets and reply reactions', async () => {
    await subscribe();
    const r = await reply();
    await app.setMessageReaction('other', project.slug, channel, r.id, 'eyes', true);
    const notification = (await app.queryInbox('other', { category: 'REPLY' })).items[0]!;
    await softDelete(root.id);
    await expect(read()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(reply('After deletion')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(subscribe()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      app.setMessageReaction('other', project.slug, channel, r.id, 'eyes', false),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.queryInbox('other', { category: 'REPLY' })).items).toEqual([]);
    await expect(app.markNotificationRead('other', notification.id, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await app.archiveNotifications('other', [notification.id])).toEqual([]);
    expect((await app.readChannelHistory(project.slug, channel, 'member')).threadSummaries).toEqual(
      [],
    );
    expect((await app.getScopedChannel(project.slug, channel, 'member')).messages).toEqual([]);
    expect((await app.readChannelConversation(project.slug, channel, 'member')).messages).toEqual(
      [],
    );
  });
  it.skipIf(process.env.TEST_PG === '1')(
    'persists replies and fan-out together, preserves legacy null roots and reloads subscriptions',
    async () => {
      if (!(app instanceof MultiplayerApp)) return;
      const raw = structuredClone(app.db) as Partial<typeof app.db>;
      delete raw.threadSubscriptions;
      for (const message of raw.messages!) delete message.threadRootId;
      const legacy = new MultiplayerApp(raw as typeof app.db);
      expect(
        (await legacy.readMessageThread(project.slug, root.id, 'member')).summary.replyCount,
      ).toBe(0);
      expect(legacy.db.messages[0]!.threadRootId).toBeNull();
      const file = path.join(await mkdtemp(path.join(tmpdir(), 'tanduna-threads-')), 'db.json');
      await persistDatabase(app.db, file);
      app = await createFileBackedApp(file);
      await subscribe();
      const r = await reply();
      app = await createFileBackedApp(file);
      expect((await read()).replies.map((m) => m.id)).toEqual([r.id]);
      expect((await read('other')).summary.viewerSubscribed).toBe(true);
      expect((await app.queryInbox('other', { category: 'REPLY' })).items).toHaveLength(1);
    },
  );
  it.skipIf(process.env.TEST_PG === '1')(
    'rolls back file reply, arrival and notifications on durable failure',
    async () => {
      if (!(app instanceof MultiplayerApp)) return;
      await subscribe();
      const before = structuredClone(app.db);
      registerTaskPublicationPersistence(app, async () => {
        throw new Error('Synthetic disk failure');
      });
      await expect(reply()).rejects.toThrow('Synthetic disk failure');
      expect(app.db).toEqual(before);
      await expect(subscribe('member')).rejects.toThrow('Synthetic disk failure');
      expect(app.db).toEqual(before);
    },
  );
  it.skipIf(process.env.TEST_PG === '1').each(['commit', 'rollback'] as const)(
    'preserves concurrent ordinary notifications and triage through reply %s and ordinary file save',
    async (outcome) => {
      if (!(app instanceof MultiplayerApp)) return;
      await subscribe();
      const notifications = app.db.notifications;
      const existing = (await app.inbox('observer'))[0]!;
      expect(existing).toBeDefined();
      const file = path.join(
        await mkdtemp(path.join(tmpdir(), 'tanduna-threads-notification-race-')),
        'db.json',
      );
      await persistDatabase(app.db, file);
      let entered!: () => void, release!: () => void;
      const started = new Promise<void>((resolve) => {
          entered = resolve;
        }),
        held = new Promise<void>((resolve) => {
          release = resolve;
        });
      // Hold the staged phase inside the same serializer used by real file
      // persistence. The ordinary save below uses the real atomic writer and
      // must capture committed current state after this phase releases the queue.
      registerTaskPublicationPersistence(app, (snapshot, commit) =>
        withSerializedFilePersistence(file, async () => {
          entered();
          await held;
          if (outcome === 'rollback') throw new Error('Synthetic staged reply failure');
          await writeFile(file, JSON.stringify(snapshot));
          commit();
        }),
      );
      const pending = reply('Staged reply', 'notification-race').then(
        (message) => ({ message }),
        (error) => ({ error }),
      );
      await started;
      const marked = await app.markNotificationRead('observer', existing.id, true);
      const archived = (await app.archiveNotifications('observer', [existing.id]))[0]!;
      await app.inviteToProject('owner', project.id, 'outsider@threads.invalid', 'MEMBER');
      const invitation = (await app.inbox('outsider'))[0]!;
      expect(invitation).toBeDefined();
      await app.inviteToProject('owner', project.id, 'member@threads.invalid', 'MEMBER');
      const secondInvitation = (await app.inbox('member')).find(
        (n) => n.title === 'Project invitation',
      )!;
      expect(secondInvitation).toBeDefined();
      let ordinarySaved = false;
      const ordinarySave = persistDatabase(app.db, file).then(() => {
        ordinarySaved = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(ordinarySaved).toBe(false);
      expect((await app.queryInbox('other', { category: 'REPLY' })).items).toEqual([]);
      release();
      const result = await pending;
      await ordinarySave;
      if (outcome === 'commit') expect(result).toHaveProperty('message.threadRootId', root.id);
      else expect(result).toMatchObject({ error: new Error('Synthetic staged reply failure') });
      // No shared-array replacement: this protects every ordinary producer,
      // irrespective of which API appended its notification while the writer waited.
      expect(app.db.notifications).toBe(notifications);
      for (const [actor, id] of [
        ['outsider', invitation.id],
        ['member', secondInvitation.id],
      ] as const)
        expect((await app.inbox(actor)).map((n) => n.id)).toContain(id);
      const triaged = app.db.notifications.find((n) => n.id === existing.id)!;
      expect(triaged).toMatchObject({
        read: true,
        readAt: marked.readAt,
        archivedAt: archived.archivedAt,
      });
      const expectedReplies = outcome === 'commit' ? 1 : 0;
      expect((await app.queryInbox('other', { category: 'REPLY' })).items).toHaveLength(
        expectedReplies,
      );
      const saved = JSON.parse(await readFile(file, 'utf8')) as AppDatabase;
      expect(saved.notifications).toEqual(app.db.notifications);
      expect(saved.messages.filter((m) => m.threadRootId === root.id)).toHaveLength(
        expectedReplies,
      );
      expect(saved.messageArrivalPositions).toEqual(app.db.messageArrivalPositions);
      const reloaded = await createFileBackedApp(file);
      expect((await reloaded.inbox('outsider')).map((n) => n.id)).toContain(invitation.id);
      expect((await reloaded.inbox('member')).map((n) => n.id)).toContain(secondInvitation.id);
      expect(
        (await reloaded.queryInbox('observer', { state: 'ARCHIVED' })).items.find(
          (n) => n.id === existing.id,
        ),
      ).toMatchObject({ read: true, readAt: marked.readAt, archivedAt: archived.archivedAt });
      expect((await reloaded.queryInbox('other', { category: 'REPLY' })).items).toHaveLength(
        expectedReplies,
      );
    },
  );
  it.skipIf(process.env.TEST_PG === '1')(
    'queues root posts and unsubscribe behind staged reply without lost writes',
    async () => {
      if (!(app instanceof MultiplayerApp)) return;
      await subscribe();
      let entered!: () => void, release!: () => void;
      const started = new Promise<void>((r) => {
          entered = r;
        }),
        held = new Promise<void>((r) => {
          release = r;
        });
      let calls = 0;
      const durable: AppDatabase[] = [];
      registerTaskPublicationPersistence(app, async (snapshot, commit) => {
        if (calls++ === 0) {
          entered();
          await held;
        }
        durable.push(structuredClone(snapshot));
        commit();
      });
      const pending = reply();
      await started;
      let done = false;
      const off = subscribe('other', false).then(() => {
        done = true;
      });
      const rootPost = app.postMessage('owner', channel, 'Concurrent root', 'concurrent-root');
      await new Promise((r) => setImmediate(r));
      expect(done).toBe(false);
      expect((await read()).replies).toEqual([]);
      expect((await app.queryInbox('other', { category: 'REPLY' })).items).toEqual([]);
      release();
      const [r, , posted] = await Promise.all([pending, off, rootPost]);
      expect((await read()).replies.map((m) => m.id)).toEqual([r.id]);
      expect((await read('other')).summary.viewerSubscribed).toBe(false);
      expect(
        (await app.readChannelHistory(project.slug, channel, 'owner')).messages.map((m) => m.id),
      ).toContain(posted.id);
      expect((await app.queryInbox('other', { category: 'REPLY' })).items).toHaveLength(1);
      expect(durable).toHaveLength(3);
      for (const snapshot of durable) {
        expect(snapshot.messages.some((m) => m.id === r.id)).toBe(true);
        expect(snapshot.notifications.filter((n) => n.replyMessageId === r.id)).toHaveLength(1);
      }
      const saved = durable.at(-1)!;
      expect(saved.messages.map((m) => m.id)).toEqual(app.db.messages.map((m) => m.id));
      expect(saved.messageArrivalPositions).toEqual(app.db.messageArrivalPositions);
      expect(saved.projectMessageCounters).toEqual(app.db.projectMessageCounters);
      expect(saved.threadSubscriptions).toEqual(app.db.threadSubscriptions);
      expect(new Set(saved.messageArrivalPositions.map((p) => p.position)).size).toBe(3);
    },
  );
});
