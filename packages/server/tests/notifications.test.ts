import { afterEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { emptyDatabase, type Notification } from '../src/models.js';

function notification(overrides: Partial<Notification> & Pick<Notification, 'id' | 'createdAt'>): Notification {
  return {
    userId: 'usr_alice',
    title: overrides.id,
    body: `${overrides.id} body`,
    read: false,
    category: null,
    targetUrl: null,
    readAt: null,
    archivedAt: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('file-backed notification triage', () => {
  it('hydrates legacy rows without inventing category, target, or timestamps', async () => {
    const db = emptyDatabase();
    db.notifications.push({
      id: 'ntf_legacy',
      userId: 'usr_alice',
      title: 'Legacy',
      body: 'Saved before triage metadata',
      read: true,
      createdAt: 100,
    });
    const app = new MultiplayerApp(db);

    await expect(app.inbox('usr_alice')).resolves.toEqual([
      {
        id: 'ntf_legacy',
        userId: 'usr_alice',
        title: 'Legacy',
        body: 'Saved before triage metadata',
        read: true,
        category: null,
        targetUrl: null,
        readAt: null,
        archivedAt: null,
        createdAt: 100,
      },
    ]);
  });

  it('pages by createdAt and id without shifting after a newer arrival', async () => {
    const app = new MultiplayerApp();
    app.db.notifications.push(
      notification({ id: 'ntf_b', createdAt: 300, category: 'REVIEW', targetUrl: '/p/neon/pulls/1' }),
      notification({ id: 'ntf_a', createdAt: 300, category: 'REVIEW', targetUrl: '/p/neon/pulls/2' }),
      notification({ id: 'ntf_c', createdAt: 200, category: 'TASK', targetUrl: '/p/neon/tasks/1' }),
    );

    const first = await app.queryInbox('usr_alice', { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(['ntf_b', 'ntf_a']);
    expect(first.nextCursor).not.toBeNull();

    app.db.notifications.push(notification({ id: 'ntf_new', createdAt: 400, category: 'MENTION' }));
    const second = await app.queryInbox('usr_alice', { limit: 2, cursor: first.nextCursor });
    expect(second.items.map((item) => item.id)).toEqual(['ntf_c']);
    expect(second.nextCursor).toBeNull();
    expect((await app.queryInbox('usr_alice', { limit: 2 })).items.map((item) => item.id)).toEqual([
      'ntf_new',
      'ntf_b',
    ]);
  });

  it('filters unread, read, category, and archived rows independently', async () => {
    const app = new MultiplayerApp();
    app.db.notifications.push(
      notification({ id: 'ntf_unread_review', createdAt: 400, category: 'REVIEW' }),
      notification({ id: 'ntf_read_review', createdAt: 300, category: 'REVIEW', read: true }),
      notification({ id: 'ntf_unread_task', createdAt: 200, category: 'TASK' }),
      notification({ id: 'ntf_archived', createdAt: 100, category: 'REVIEW', archivedAt: 500 }),
    );

    expect((await app.queryInbox('usr_alice', { state: 'UNREAD' })).items.map((item) => item.id)).toEqual([
      'ntf_unread_review',
      'ntf_unread_task',
    ]);
    expect((await app.queryInbox('usr_alice', { state: 'READ' })).items.map((item) => item.id)).toEqual([
      'ntf_read_review',
    ]);
    expect((await app.queryInbox('usr_alice', { category: 'REVIEW' })).items.map((item) => item.id)).toEqual([
      'ntf_unread_review',
      'ntf_read_review',
    ]);
    expect((await app.queryInbox('usr_alice', { state: 'ARCHIVED' })).items.map((item) => item.id)).toEqual([
      'ntf_archived',
    ]);
    expect((await app.inbox('usr_alice')).map((item) => item.id)).toEqual([
      'ntf_unread_review',
      'ntf_read_review',
      'ntf_unread_task',
      'ntf_archived',
    ]);
  });

  it('keeps read and archive mutations idempotent', async () => {
    const app = new MultiplayerApp();
    app.db.notifications.push(
      notification({ id: 'ntf_b', createdAt: 200 }),
      notification({ id: 'ntf_a', createdAt: 100, read: true }),
    );
    vi.spyOn(Date, 'now').mockReturnValue(1_000);

    const firstRead = await app.markNotificationRead('usr_alice', 'ntf_b', true);
    expect(firstRead).toMatchObject({ read: true, readAt: 1_000 });
    vi.mocked(Date.now).mockReturnValue(2_000);
    expect((await app.markNotificationRead('usr_alice', 'ntf_b', true)).readAt).toBe(1_000);
    expect(await app.markNotificationRead('usr_alice', 'ntf_b', false)).toMatchObject({ read: false, readAt: null });
    expect(await app.markNotificationRead('usr_alice', 'ntf_b', false)).toMatchObject({ read: false, readAt: null });

    vi.mocked(Date.now).mockReturnValue(3_000);
    const archived = await app.archiveNotifications('usr_alice', ['ntf_a', 'ntf_b', 'ntf_a', 'ntf_missing']);
    expect(archived.map((item) => item.id)).toEqual(['ntf_b', 'ntf_a']);
    expect(archived.map((item) => item.archivedAt)).toEqual([3_000, 3_000]);
    expect(archived.map((item) => item.read)).toEqual([false, true]);
    vi.mocked(Date.now).mockReturnValue(4_000);
    expect((await app.archiveNotifications('usr_alice', ['ntf_b']))[0]?.archivedAt).toBe(3_000);
    expect((await app.queryInbox('usr_alice')).items).toEqual([]);
    expect((await app.queryInbox('usr_alice', { state: 'ARCHIVED' })).items).toHaveLength(2);
  });

  it('rejects malformed cursors, limits, and oversized archive batches', async () => {
    const app = new MultiplayerApp();
    await expect(app.queryInbox('usr_alice', { cursor: 'bad' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.queryInbox('usr_alice', { limit: 0 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.archiveNotifications('usr_alice', Array.from({ length: 101 }, (_, index) => `ntf_${index}`))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });
});

// Chat is gone, but notices saved for its replies and mentions are still rows in the store.
describe('saved chat notices', () => {
  it('disappear from the Inbox once the reader leaves the project, and ordinary notices stay', async () => {
    const db = emptyDatabase();
    db.projectMembers.push({ projectId: 'prj_1', userId: 'usr_alice', role: 'MEMBER', sponsored: false, createdAt: 1 });
    db.messages.push({
      id: 'msg_1', projectId: 'prj_1', channelId: 'chn_1', authorUserId: 'usr_bob', authorType: 'HUMAN',
      body: 'Hello', createdAt: 1, deletedAt: null, nonce: 'one',
    });
    db.notifications.push(
      notification({ id: 'ntf_ordinary', createdAt: 100 }),
      notification({ id: 'ntf_reply', createdAt: 200, category: 'REPLY', replyMessageId: 'msg_1' }),
      notification({ id: 'ntf_mention', createdAt: 300, category: 'MENTION', mentionMessageId: 'msg_1' }),
    );
    const app = new MultiplayerApp(db);
    const listed = async () => (await app.queryInbox('usr_alice')).items.map((item) => item.id);
    expect(await listed()).toEqual(['ntf_mention', 'ntf_reply', 'ntf_ordinary']);

    db.projectMembers.length = 0;

    expect(await listed()).toEqual(['ntf_ordinary']);
    expect((await app.inbox('usr_alice')).map((item) => item.id)).toEqual(['ntf_ordinary']);
    await expect(app.markNotificationRead('usr_alice', 'ntf_mention', true)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await app.archiveNotifications('usr_alice', ['ntf_mention', 'ntf_reply'])).toEqual([]);
  });
});
