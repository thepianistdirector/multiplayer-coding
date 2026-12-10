import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertUser, openPgHarness, projectInput, resetHarness, type PgHarness } from './harness.js';

describe.runIf(process.env.TEST_PG === '1')('postgres notification triage', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice-notifications@local.test',
      username: 'alicenotifications',
    });
  });

  afterAll(async () => {
    await harness.close();
  });

  async function insertNotification(input: {
    id: string;
    createdAt: number;
    read?: boolean;
    category?: string | null;
    targetUrl?: string | null;
    archivedAt?: number | null;
  }) {
    await harness.owner.query(
      `INSERT INTO notifications (
         id, user_id, title, body, read, category, target_url, read_at, archived_at, created_at
       ) VALUES ($1, 'usr_alice', $2, $3, $4, $5, $6, NULL, $7, $8)`,
      [
        input.id,
        input.id,
        `${input.id} body`,
        input.read ?? false,
        input.category ?? null,
        input.targetUrl ?? null,
        input.archivedAt ?? null,
        input.createdAt,
      ],
    );
  }

  it('preserves legacy null metadata and pages stably after a newer arrival', async () => {
    await insertNotification({ id: 'ntf_b', createdAt: 300, category: 'REVIEW', targetUrl: '/p/neon/pulls/1' });
    await insertNotification({ id: 'ntf_a', createdAt: 300, category: 'REVIEW', targetUrl: '/p/neon/pulls/2' });
    await insertNotification({ id: 'ntf_c', createdAt: 200, category: 'TASK' });
    await insertNotification({ id: 'ntf_legacy', createdAt: 100 });

    const first = await harness.app.queryInbox('usr_alice', { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(['ntf_b', 'ntf_a']);
    expect(first.nextCursor).not.toBeNull();

    await insertNotification({ id: 'ntf_new', createdAt: 400, category: 'MENTION' });
    const second = await harness.app.queryInbox('usr_alice', { limit: 2, cursor: first.nextCursor });
    expect(second.items.map((item) => item.id)).toEqual(['ntf_c', 'ntf_legacy']);
    expect(second.items[1]).toMatchObject({
      category: null,
      targetUrl: null,
      readAt: null,
      archivedAt: null,
    });
    expect(second.nextCursor).toBeNull();
    expect((await harness.app.queryInbox('usr_alice', { limit: 2 })).items.map((item) => item.id)).toEqual([
      'ntf_new',
      'ntf_b',
    ]);
  });

  it('filters active state and category while compatibility inbox includes archived rows', async () => {
    await insertNotification({ id: 'ntf_unread_review', createdAt: 400, category: 'REVIEW' });
    await insertNotification({ id: 'ntf_read_review', createdAt: 300, category: 'REVIEW', read: true });
    await insertNotification({ id: 'ntf_unread_task', createdAt: 200, category: 'TASK' });
    await insertNotification({ id: 'ntf_archived', createdAt: 100, category: 'REVIEW', archivedAt: 500 });

    expect((await harness.app.queryInbox('usr_alice', { state: 'UNREAD' })).items.map((item) => item.id)).toEqual([
      'ntf_unread_review',
      'ntf_unread_task',
    ]);
    expect((await harness.app.queryInbox('usr_alice', { state: 'READ' })).items.map((item) => item.id)).toEqual([
      'ntf_read_review',
    ]);
    expect((await harness.app.queryInbox('usr_alice', { category: 'REVIEW' })).items.map((item) => item.id)).toEqual([
      'ntf_unread_review',
      'ntf_read_review',
    ]);
    expect((await harness.app.queryInbox('usr_alice', { state: 'ARCHIVED' })).items.map((item) => item.id)).toEqual([
      'ntf_archived',
    ]);
    expect((await harness.app.inbox('usr_alice')).map((item) => item.id)).toEqual([
      'ntf_unread_review',
      'ntf_read_review',
      'ntf_unread_task',
      'ntf_archived',
    ]);
  });

  it('keeps read and bulk archive mutations idempotent', async () => {
    await insertNotification({ id: 'ntf_b', createdAt: 200 });
    await insertNotification({ id: 'ntf_a', createdAt: 100, read: true });

    const firstRead = await harness.app.markNotificationRead('usr_alice', 'ntf_b', true);
    expect(firstRead.read).toBe(true);
    expect(firstRead.readAt).not.toBeNull();
    expect((await harness.app.markNotificationRead('usr_alice', 'ntf_b', true)).readAt).toBe(firstRead.readAt);
    expect(await harness.app.markNotificationRead('usr_alice', 'ntf_b', false)).toMatchObject({ read: false, readAt: null });
    expect(await harness.app.markNotificationRead('usr_alice', 'ntf_b', false)).toMatchObject({ read: false, readAt: null });

    const archived = await harness.app.archiveNotifications('usr_alice', ['ntf_a', 'ntf_b', 'ntf_a', 'ntf_missing']);
    expect(archived.map((item) => item.id)).toEqual(['ntf_b', 'ntf_a']);
    expect(archived.every((item) => item.archivedAt !== null)).toBe(true);
    expect(archived.map((item) => item.read)).toEqual([false, true]);
    const archivedAt = archived[0]?.archivedAt;
    expect((await harness.app.archiveNotifications('usr_alice', ['ntf_b']))[0]?.archivedAt).toBe(archivedAt);
    expect((await harness.app.queryInbox('usr_alice')).items).toEqual([]);
    expect((await harness.app.queryInbox('usr_alice', { state: 'ARCHIVED' })).items).toHaveLength(2);
  });

  it('rejects malformed cursors, limits, and oversized archive batches', async () => {
    const invalid = { code: 'INVALID_INPUT' };
    await expect(harness.app.queryInbox('usr_alice', { cursor: 'bad' })).rejects.toMatchObject(invalid);
    await expect(harness.app.queryInbox('usr_alice', { limit: 0 })).rejects.toMatchObject(invalid);
    await expect(
      harness.app.archiveNotifications('usr_alice', Array.from({ length: 101 }, (_, index) => `ntf_${index}`)),
    ).rejects.toMatchObject(invalid);
  });
});

// Chat is gone, but its rows and their row-level security stay until the tables are dropped.
describe.runIf(process.env.TEST_PG === '1')('postgres saved chat notices', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
    await resetHarness(harness);
  });

  afterAll(async () => {
    await harness.close();
  });

  it('hides a reply notice once the reader leaves the project, and keeps ordinary notices', async () => {
    for (const id of ['usr_owner', 'usr_alice'])
      await insertUser(harness.owner, { id, email: `${id}@chat-notices.test`, username: id.replace('_', '') });
    const project = await harness.app.createSeedProject('usr_owner', projectInput('chat-notices'));
    await harness.app.joinCommunity('usr_alice', project.id);
    const message = (id: string, root: string | null) =>
      harness.owner.query(
        `INSERT INTO messages (id, project_id, channel_id, thread_root_id, author_user_id, author_type, body, nonce, created_at)
         SELECT $1, project_id, id, $2, 'usr_owner', 'HUMAN', 'Hello', $1, 1 FROM channels WHERE project_id = $3 ORDER BY id LIMIT 1`,
        [id, root, project.id],
      );
    await message('msg_root', null);
    await message('msg_reply', 'msg_root');
    await harness.owner.query(
      `INSERT INTO notifications (id, user_id, title, body, read, category, reply_message_id, created_at)
       VALUES ('ntf_ordinary', 'usr_alice', 'Ordinary', 'Body', false, NULL, NULL, 100),
              ('ntf_reply', 'usr_alice', 'Reply', 'Body', false, 'REPLY', 'msg_reply', 200)`,
    );
    const listed = async () => (await harness.app.queryInbox('usr_alice')).items.map((item) => item.id);
    expect(await listed()).toEqual(['ntf_reply', 'ntf_ordinary']);

    await harness.owner.query("DELETE FROM project_members WHERE project_id = $1 AND user_id = 'usr_alice'", [
      project.id,
    ]);

    expect(await listed()).toEqual(['ntf_ordinary']);
    await expect(harness.app.markNotificationRead('usr_alice', 'ntf_reply', true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await harness.app.archiveNotifications('usr_alice', ['ntf_reply'])).toEqual([]);
  });
});
