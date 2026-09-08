import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MultiplayerApp } from '../src/app.js';
import { mentionCandidates } from '../src/message-mentions.js';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import type { Message, Project } from '../src/models.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

import { mentionCorpus } from './helpers/mention-corpus.js';
describe('literal mention candidates', () => {
  it.each(mentionCorpus)('preserves exact eligible occurrences in %j', (body, tokens) => {
    expect(mentionCandidates(body).map((m) => body.slice(m.start, m.end))).toEqual(tokens);
  });
  it('uses UTF-16 positions without changing CRLF or astral characters', () => {
    expect(mentionCandidates('🙂 @ALICE\r\n@bob')).toEqual([
      { start: 3, end: 9, username: 'alice' },
      { start: 11, end: 15, username: 'bob' },
    ]);
  });
});

afterAll(async () => {
  await ownerTestPool()?.end();
});
describe('saved mentions and notification fan-out', () => {
  let app: TestApp, project: Project, channel: string, root: Message;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'alice', 'bob', 'outsider', 'pending'])
      await app.createSeedUser({
        id,
        email: `${id}@mentions.invalid`,
        username: id,
        displayName: id,
        password: 'mentions-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'mentions',
      name: 'Mentions',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('alice', project.id);
    await app.joinCommunity('bob', project.id);
    if (app instanceof MultiplayerApp)
      app.db.users.find((u) => u.id === 'pending')!.usernameClaimedAt = null;
    else
      await ownerTestPool()!.query("UPDATE users SET username_claimed_at=NULL WHERE id='pending'");
    root = await app.postMessage('owner', channel, 'Original root', 'root');
  });
  const mentionsInbox = (user = 'alice') => app.queryInbox(user, { category: 'MENTION' });
  it('resolves every occurrence, exposes no membership eligibility, and preserves exact body across all projections', async () => {
    const body = '🙂 Hi (@ALICE), @alice, @outsider, @pending, @unknown. `@bob`\r\n';
    const m = await app.postMessage('owner', channel, body, 'mentions');
    expect(m.body).toBe(body);
    expect(
      m.mentions?.map((x) => ({
        text: body.slice(x.start, x.end),
        id: x.userId,
        username: x.username,
      })),
    ).toEqual([
      { text: '@ALICE', id: 'alice', username: 'alice' },
      { text: '@alice', id: 'alice', username: 'alice' },
      { text: '@outsider', id: 'outsider', username: 'outsider' },
    ]);
    for (const projection of [
      (await app.readChannelHistory(project.slug, channel, null)).messages.find(
        (x) => x.id === m.id,
      ),
      (await app.readChannelConversation(project.slug, channel, null)).messages.find(
        (x) => x.id === m.id,
      ),
      (await app.getScopedChannel(project.slug, channel, null)).messages.find((x) => x.id === m.id),
      (await app.readMessageThread(project.slug, m.id, null)).root,
    ])
      expect(projection).toMatchObject({ body, mentions: m.mentions });
    const inbox = await mentionsInbox();
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({
      mentionMessageId: m.id,
      targetUrl: `/p/mentions/threads/${m.id}`,
    });
    expect((await mentionsInbox('outsider')).items).toHaveLength(0);
    expect((await mentionsInbox('bob')).items).toHaveLength(0);
    expect(Object.keys(m.mentions![0]!).sort()).toEqual(['end', 'start', 'userId', 'username']);
  });
  it('gives MENTION priority for subscribed recipients while other subscribers receive one REPLY', async () => {
    await app.setThreadSubscription('alice', project.slug, root.id, true);
    await app.setThreadSubscription('bob', project.slug, root.id, true);
    const reply = await app.postThreadReply(
      'owner',
      project.slug,
      root.id,
      '@alice @ALICE @owner',
      'reply',
    );
    const alice = (await app.queryInbox('alice')).items.filter(
      (n) => n.mentionMessageId === reply.id || n.replyMessageId === reply.id,
    );
    expect(alice).toHaveLength(1);
    expect(alice[0]?.category).toBe('MENTION');
    expect(alice[0]?.targetUrl).toBe(
      `/p/mentions/threads/${root.id}?reply=${reply.id}#message-${reply.id}`,
    );
    expect(
      (await app.queryInbox('bob')).items.filter((n) => n.replyMessageId === reply.id),
    ).toHaveLength(1);
    expect((await mentionsInbox('owner')).items).toEqual([]);
    expect((await app.readMessageThread(project.slug, root.id, null)).replies[0]).toMatchObject({
      mentions: reply.mentions,
    });
  });
  it('returns original saved metadata on changed-body retries and concurrent nonce races', async () => {
    const publish = vi.spyOn(app.adapters.realtime, 'publish');
    const [a, b] = await Promise.all([
      app.postMessage('owner', channel, '@alice', 'race'),
      app.postMessage('owner', channel, '@bob', 'race'),
    ]);
    expect(a).toEqual(b);
    expect(a.mentions).toHaveLength(1);
    expect(await app.postMessage('owner', channel, '@outsider', 'race')).toEqual(a);
    expect((await mentionsInbox(a.mentions![0]!.userId)).items).toHaveLength(1);
    expect(publish.mock.calls.filter((c) => c[1] === 'message.created')).toHaveLength(1);
    const r = await app.postThreadReply('owner', project.slug, root.id, '@bob', 'reply-retry');
    expect(await app.postThreadReply('owner', project.slug, root.id, '', 'reply-retry')).toEqual(r);
    await expect(app.postMessage('owner', channel, '@alice', 'reply-retry')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(
      app.postThreadReply('alice', project.slug, root.id, '@bob', 'reply-retry'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (await mentionsInbox('bob')).items.filter((n) => n.mentionMessageId === r.id),
    ).toHaveLength(1);
  });
  it('isolates returned occurrence arrays and objects from durable file state', async () => {
    const saved = await app.postMessage('owner', channel, '@alice @alice', 'isolation');
    const expected = structuredClone(saved.mentions);
    saved.mentions![0]!.username = 'outsider';
    saved.mentions!.push({ start: 0, end: 1, userId: 'forged', username: 'forged' });
    const replay = await app.postMessage('owner', channel, '@bob', 'isolation');
    expect(replay.mentions).toEqual(expected);
    const projections = [
      (await app.readChannelHistory(project.slug, channel, null)).messages.find(
        (m) => m.id === replay.id,
      )!,
      (await app.readChannelConversation(project.slug, channel, null)).messages.find(
        (m) => m.id === replay.id,
      )!,
      (await app.getScopedChannel(project.slug, channel, null)).messages.find(
        (m) => m.id === replay.id,
      )!,
      (await app.readMessageThread(project.slug, replay.id, null)).root,
    ];
    for (const row of projections) {
      expect(row.mentions).toEqual(expected);
      row.mentions![0]!.start = 999;
      row.mentions!.length = 1;
    }
    replay.mentions!.length = 0;
    const reply = await app.postThreadReply(
      'owner',
      project.slug,
      root.id,
      '@bob',
      'reply-isolation',
    );
    const replyExpected = structuredClone(reply.mentions);
    reply.mentions![0]!.username = 'forged';
    expect(
      (await app.postThreadReply('owner', project.slug, root.id, '@alice', 'reply-isolation'))
        .mentions,
    ).toEqual(replyExpected);
    const replyProjection = (await app.readMessageThread(project.slug, root.id, null)).replies[0]!;
    replyProjection.mentions![0]!.start = 99;
    expect((await app.readMessageThread(project.slug, root.id, null)).replies[0]!.mentions).toEqual(
      replyExpected,
    );

    expect((await app.readMessageThread(project.slug, replay.id, null)).root.mentions).toEqual(
      expected,
    );
    expect((await app.postMessage('owner', channel, '@bob', 'isolation')).mentions).toEqual(
      expected,
    );
  });
  it('retains every repeated occurrence at existing root and reply transport limits', async () => {
    const rootBody = '@bob '.repeat(4000),
      replyBody = '@alice '.repeat(1428) + '    ';
    expect(rootBody.length).toBe(20000);
    expect(replyBody.length).toBe(10000);
    const m = await app.postMessage('owner', channel, rootBody, 'many');
    expect(m.body).toBe(rootBody);
    expect(m.mentions).toHaveLength(4000);
    expect(
      m.mentions?.every((x, i) => x.start === i * 5 && x.end === i * 5 + 4 && x.userId === 'bob'),
    ).toBe(true);
    const r = await app.postThreadReply('owner', project.slug, root.id, replyBody, 'many-reply');
    expect(r.body).toBe(replyBody);
    expect(r.mentions).toHaveLength(1428);
    expect(
      r.mentions?.every((x, i) => x.start === i * 7 && x.end === i * 7 + 6 && x.userId === 'alice'),
    ).toBe(true);
    expect(
      (await mentionsInbox('bob')).items.filter((n) => n.mentionMessageId === m.id),
    ).toHaveLength(1);
    expect(
      (await mentionsInbox('alice')).items.filter((n) => n.mentionMessageId === r.id),
    ).toHaveLength(1);
  });
  it('never resolves unknown text retroactively when the handle later appears', async () => {
    const m = await app.postMessage('owner', channel, '@newperson', 'unknown');
    await app.createSeedUser({
      id: 'newperson',
      email: 'new@mentions.invalid',
      username: 'newperson',
      displayName: 'New',
      password: 'mentions-password',
    });
    await app.joinCommunity('newperson', project.id);
    expect((await app.readMessageThread(project.slug, m.id, null)).root.mentions).toEqual([]);
    expect((await app.postMessage('owner', channel, '@newperson', 'unknown')).mentions).toEqual([]);
    expect((await mentionsInbox('newperson')).items).toEqual([]);
  });
  it('hides notifications after membership loss and prevents triage of the hidden row', async () => {
    const message = await app.postMessage('owner', channel, '@alice', 'removed');
    const id = (await mentionsInbox()).items[0]!.id;
    if (app instanceof MultiplayerApp)
      app.db.projectMembers = app.db.projectMembers.filter((m) => m.userId !== 'alice');
    else
      await ownerTestPool()!.query(
        "DELETE FROM project_members WHERE project_id=$1 AND user_id='alice'",
        [project.id],
      );
    expect((await mentionsInbox()).items).toEqual([]);
    await expect(app.markNotificationRead('alice', id, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await app.archiveNotifications('alice', [id])).toEqual([]);
    // Public-profile mention metadata remains visible; it is not a membership list.
    expect(
      (await app.readChannelHistory(project.slug, channel, null)).messages.find(
        (m) => m.id === message.id,
      )?.mentions,
    ).toHaveLength(1);
  });
  it.each(['reply', 'root'] as const)(
    'hides a mention notification after soft deletion of %s',
    async (target) => {
      const reply = await app.postThreadReply('owner', project.slug, root.id, '@alice', 'delete');
      const id = target === 'root' ? root.id : reply.id;
      if (app instanceof MultiplayerApp) app.db.messages.find((m) => m.id === id)!.deletedAt = 10;
      else await ownerTestPool()!.query('UPDATE messages SET deleted_at=10 WHERE id=$1', [id]);
      expect((await mentionsInbox()).items).toEqual([]);
    },
  );
  it('invalidates stale spans and typed mentions after a direct body change without generating replacement notifications', async () => {
    const m = await app.postMessage('owner', channel, '@alice', 'edit');
    if (app instanceof MultiplayerApp) app.db.messages.find((x) => x.id === m.id)!.body = '@bob';
    else await ownerTestPool()!.query('UPDATE messages SET body=$1 WHERE id=$2', ['@bob', m.id]);
    expect((await app.readMessageThread(project.slug, m.id, null)).root.mentions).toEqual([]);
    expect((await mentionsInbox()).items).toEqual([]);
    expect((await mentionsInbox('bob')).items).toEqual([]);
    expect((await app.postMessage('owner', channel, '@alice', 'edit')).mentions).toEqual([]);
  });
  it.skipIf(process.env.TEST_PG === '1')(
    'hydrates old file fixtures with empty metadata without interpreting their text',
    async () => {
      const legacy = structuredClone((app as MultiplayerApp).db);
      legacy.messages.find((m) => m.id === root.id)!.body = 'Old @alice text';
      Reflect.deleteProperty(legacy, 'messageMentions');
      const reopened = new MultiplayerApp(legacy, app.adapters);
      expect((await reopened.readMessageThread(project.slug, root.id, null)).root.mentions).toEqual(
        [],
      );
      expect((await reopened.postMessage('owner', channel, '@alice', 'root')).mentions).toEqual([]);
      expect((await reopened.queryInbox('alice', { category: 'MENTION' })).items).toEqual([]);
    },
  );
  it.skipIf(process.env.TEST_PG === '1')(
    'rolls back all staged data and realtime on failed file save, then saves/reloads exactly once',
    async () => {
      const fileApp = app as MultiplayerApp;
      const before = structuredClone(fileApp.db);
      const publish = vi.spyOn(app.adapters.realtime, 'publish');
      registerTaskPublicationPersistence(fileApp, async () => {
        throw new Error('Synthetic disk failure');
      });
      await expect(app.postMessage('owner', channel, '@alice', 'disk')).rejects.toThrow(
        'Synthetic disk failure',
      );
      await expect(
        app.postThreadReply('owner', project.slug, root.id, '@alice', 'disk-reply'),
      ).rejects.toThrow('Synthetic disk failure');
      expect(fileApp.db).toEqual(before);
      expect(publish).not.toHaveBeenCalled();
      const dir = await mkdtemp(path.join(tmpdir(), 'mention-file-'));
      const file = path.join(dir, 'app.json');
      registerTaskPublicationPersistence(fileApp, async (snapshot, commit) =>
        persistDatabase(snapshot, file, commit),
      );
      const saved = await app.postMessage('owner', channel, '@alice', 'disk');
      const persisted = JSON.parse(await readFile(file, 'utf8'));
      expect(
        persisted.messageMentions.find((m: { messageId: string }) => m.messageId === saved.id)
          .occurrences,
      ).toEqual(saved.mentions);
      const reopened = await createFileBackedApp(file);
      expect(await reopened.postMessage('owner', channel, '@bob', 'disk')).toEqual(saved);
      expect((await reopened.queryInbox('alice', { category: 'MENTION' })).items).toHaveLength(1);
    },
  );
});
