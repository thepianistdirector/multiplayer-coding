import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { MultiplayerApp } from '../src/app.js';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import { channelHistoryCursor, type ChannelHistoryQuery } from '../src/channel-history.js';
import type { Message, Project } from '../src/models.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const password = 'history-fixture-password';
const compare = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));
afterAll(async () => {
  await ownerTestPool()?.end();
});
describe('bounded channel history and explicit read state', () => {
  let app: TestApp, project: Project, channel: string, other: string, beforeJoinId: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'observer', 'outsider'])
      await app.createSeedUser({
        id,
        email: id + '@history.invalid',
        username: 'history_' + id,
        displayName: id,
        password,
      });
    project = await app.createSeedProject('owner', {
      slug: 'channel-history',
      name: 'History',
      tagline: 'Fixture',
      descriptionMarkdown: 'Local synthetic fixture',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const workspace = await app.loadProjectWorkspace(project.slug, 'owner');
    channel = workspace.channels[0]!.id;
    other = workspace.channels[1]!.id;
    beforeJoinId = (await app.postMessage('owner', channel, 'Before joining', 'before-join')).id;
    await app.joinCommunity('member', project.id);
    const invite = await app.inviteToProject(
      'owner',
      project.id,
      'observer@history.invalid',
      'OBSERVER',
    );
    await app.acceptInvite('observer', invite.token);
  });
  async function post(body: string, nonce = body): Promise<Message> {
    return app.postMessage('owner', channel, body, nonce);
  }
  async function setTime(ids: string[], time: number) {
    if (app instanceof MultiplayerApp) {
      for (const m of app.db.messages) if (ids.includes(m.id)) m.createdAt = time;
    } else
      await ownerTestPool()!.query('UPDATE messages SET created_at=$1 WHERE id=ANY($2::text[])', [
        time,
        ids,
      ]);
  }
  async function rename(message: Message, id: string) {
    const originalId = message.id;
    if (app instanceof MultiplayerApp) {
      app.db.messages.find((m) => m.id === originalId)!.id = id;
      app.db.messageArrivalPositions.find((m) => m.messageId === originalId)!.messageId = id;
    } else await ownerTestPool()!.query('UPDATE messages SET id=$1 WHERE id=$2', [id, message.id]);
  }
  async function visibility(value: 'PUBLIC' | 'PRIVATE', draft = false) {
    if (app instanceof MultiplayerApp) {
      const p = app.db.projects.find((p) => p.id === project.id)!;
      p.visibility = value;
      if (draft) p.status = 'DRAFT';
    } else
      await ownerTestPool()!.query('UPDATE projects SET visibility=$1,status=$2 WHERE id=$3', [
        value,
        draft ? 'DRAFT' : 'ACTIVE',
        project.id,
      ]);
  }
  async function deleteMessage(id: string, physical = false) {
    if (app instanceof MultiplayerApp) {
      if (physical) app.db.messages = app.db.messages.filter((m) => m.id !== id);
      else app.db.messages.find((m) => m.id === id)!.deletedAt = 2000;
    } else
      await ownerTestPool()!.query(
        physical
          ? 'DELETE FROM messages WHERE id=$1'
          : 'UPDATE messages SET deleted_at=2000 WHERE id=$1',
        [id],
      );
  }

  it('keeps metadata bounded and preserves the existing forward and message shapes', async () => {
    const full = vi
      .spyOn(app, 'getScopedChannel')
      .mockRejectedValue(new Error('Unbounded channel read must not run'));
    const m = await post('  exact\n\nbody  ');
    const metadata = await app.getScopedChannelMetadata(project.slug, channel, 'member');
    expect(metadata).toMatchObject({ channel: { id: channel }, viewerMembershipRole: 'MEMBER' });
    expect(metadata).not.toHaveProperty('messages');
    expect(m).not.toHaveProperty('arrivalPosition');
    const forward = await app.readChannelConversation(project.slug, channel, 'member');
    expect(forward.messages.at(-1)).not.toHaveProperty('arrivalPosition');
    const history = await app.readChannelHistory(project.slug, channel, 'member');
    expect(history.messages.find((row) => row.id === m.id)).toMatchObject({
      body: '  exact\n\nbody  ',
      arrivalPosition: 2,
    });
    expect(full).not.toHaveBeenCalled();
  });
  it('walks more than two tied pages backward and forward with exactly the same boundaries', async () => {
    const saved = [];
    for (let i = 0; i < 73; i++) saved.push(await post('row ' + i));
    const ids = [beforeJoinId, ...saved.map((m) => m.id)];
    await setTime(ids, 1000);
    ids.sort(compare);
    let page = await app.readChannelHistory(project.slug, channel, 'member', { limit: 11 }),
      seen = page.messages.map((m) => m.id);
    expect(page.hasNewer).toBe(false);
    expect(page.messages.map((m) => m.id)).toEqual(ids.slice(-11));
    while (page.hasOlder) {
      page = await app.readChannelHistory(project.slug, channel, 'member', {
        before: page.olderCursor!,
        limit: 11,
      });
      seen = [...page.messages.map((m) => m.id), ...seen];
    }
    expect(seen).toEqual(ids);
    expect(new Set(seen).size).toBe(ids.length);
    const forward = [...page.messages.map((m) => m.id)];
    while (page.hasNewer) {
      page = await app.readChannelHistory(project.slug, channel, 'member', {
        after: page.newerCursor!,
        limit: 11,
      });
      forward.push(...page.messages.map((m) => m.id));
    }
    expect(forward).toEqual(ids);
  });
  it('freezes a traversal cohort while new and backdated lower-ID messages remain unread', async () => {
    const saved = [];
    for (let i = 0; i < 8; i++) saved.push(await post('old ' + i));
    await setTime(
      saved.map((m) => m.id),
      1000,
    );
    const first = await app.readChannelHistory(project.slug, channel, 'member', { limit: 3 });
    await app.advanceChannelRead('member', project.slug, channel, saved.at(-1)!.id);
    const late = await post('Late lower ID');
    await rename(late, 'a_late_lower_id');
    await setTime(['a_late_lower_id'], 1000);
    const backdated = await post('Backdated arrival');
    await setTime([backdated.id], 500);
    const state = (await app.readChannelHistory(project.slug, channel, 'member')).readState!;
    expect(state.unreadCount).toBe(2);
    expect(state.firstUnreadMessageId).toBe(backdated.id);
    let page = first;
    const ids = page.messages.map((m) => m.id);
    while (page.hasOlder) {
      page = await app.readChannelHistory(project.slug, channel, 'member', {
        before: page.olderCursor!,
        limit: 3,
      });
      expect(page.arrivalCeiling).toBe(first.arrivalCeiling);
      expect(page.readState!.observedArrivalCeiling).toBe(state.observedArrivalCeiling);
      expect(page.readState!.observedArrivalCeiling).toBeGreaterThan(page.arrivalCeiling);
      expect(page.readState!.unreadCount).toBe(2);
      ids.push(...page.messages.map((m) => m.id));
    }
    expect(ids).not.toContain('a_late_lower_id');
    expect(ids).not.toContain(backdated.id);
    expect(new Set(ids).size).toBe(9);
    const fresh = await app.readChannelHistory(project.slug, channel, 'member', {
      focus: 'unread',
      limit: 1,
    });
    expect(fresh.messages[0]!.id).toBe(backdated.id);
    expect(fresh.arrivalCeiling).toBeGreaterThan(first.arrivalCeiling);
  });
  it('uses 25/100 bounds and rejects scalar, unknown, ambiguous and malformed queries', async () => {
    for (let i = 0; i < 105; i++) await post('limit ' + i);
    expect((await app.readChannelHistory(project.slug, channel, null)).messages).toHaveLength(25);
    expect(
      (await app.readChannelHistory(project.slug, channel, null, { limit: 100 })).messages,
    ).toHaveLength(100);
    const invalid = [
      null,
      false,
      [],
      42,
      { limit: null },
      { limit: 0 },
      { limit: 101 },
      { limit: 1.2 },
      { limit: NaN },
      { limit: '2' },
      { focus: 'latest' },
      { before: 'x', after: 'x' },
      { focus: 'unread', before: 'x' },
      { extra: 1 },
      { before: null },
      { after: [] },
      { before: 'x'.repeat(2049) },
    ];
    for (const query of invalid)
      await expect(
        app.readChannelHistory(project.slug, channel, null, query as ChannelHistoryQuery),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('validates scoped real cursors and retains a tombstoned anchor', async () => {
    for (let i = 0; i < 5; i++) await post('anchor ' + i);
    const first = await app.readChannelHistory(project.slug, channel, 'member', { limit: 2 }),
      anchor = first.messages[0]!;
    await expect(
      app.readChannelHistory(project.slug, other, 'member', { before: first.olderCursor! }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    for (const before of [
      channelHistoryCursor(channel, first.arrivalCeiling, { ...anchor, id: 'missing' }),
      channelHistoryCursor(channel, first.arrivalCeiling, {
        ...anchor,
        createdAt: anchor.createdAt + 1,
      }),
      channelHistoryCursor(channel, first.arrivalCeiling + 100, anchor),
      channelHistoryCursor(channel, 0, anchor),
      'h1:%GG:1:1:id',
    ])
      await expect(
        app.readChannelHistory(project.slug, channel, 'member', { before }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await deleteMessage(anchor.id);
    const old = await app.readChannelHistory(project.slug, channel, 'member', {
      before: first.olderCursor!,
    });
    expect(old.messages).toHaveLength(4);
    expect(old.messages.map((m) => m.id)).not.toContain(anchor.id);
    await deleteMessage(anchor.id, true);
    await expect(
      app.readChannelHistory(project.slug, channel, 'member', { before: first.olderCursor! }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('starts clean on joining; only others count, including null authors', async () => {
    expect((await app.readChannelHistory(project.slug, channel, 'member')).readState).toEqual({
      observedArrivalCeiling: 1,
      readThrough: 1,
      unreadCount: 0,
      firstUnreadMessageId: null,
    });
    const otherMessage = await post('Someone else');
    const own = await app.postMessage('member', channel, 'Mine', 'mine');
    const system = await post('System');
    await setTime([otherMessage.id], 1000);
    await setTime([system.id], 2000);
    if (app instanceof MultiplayerApp)
      app.db.messages.find((m) => m.id === system.id)!.authorUserId = null;
    else
      await ownerTestPool()!.query('UPDATE messages SET author_user_id=NULL WHERE id=$1', [
        system.id,
      ]);
    for (const read of [
      () => app.readChannelHistory(project.slug, channel, 'member'),
      () => app.readChannelHistory(project.slug, channel, 'member', { focus: 'unread' }),
    ])
      expect((await read()).readState).toMatchObject({
        readThrough: 1,
        unreadCount: 2,
        firstUnreadMessageId: otherMessage.id,
      });
    const nav = await app.listChannelUnread(project.slug, 'member');
    expect(nav.channels.find((row) => row.channel.id === channel)!.readState!.unreadCount).toBe(2);
    expect(nav.channels.find((row) => row.channel.id === other)!.readState!.unreadCount).toBe(0);
    expect((await app.readChannelHistory(project.slug, channel, 'outsider')).readState).toBeNull();
    expect((await app.readChannelHistory(project.slug, channel, null)).readState).toBeNull();
    expect(
      (await app.readChannelHistory(project.slug, channel, 'member')).messages.find(
        (m) => m.id === own.id,
      ),
    ).toBeDefined();
  });
  it('advances only explicit confirmed messages, monotonically and idempotently', async () => {
    const a = await post('A'),
      b = await post('B');
    await setTime([a.id], 1000);
    await setTime([b.id], 2000);
    const first = await app.advanceChannelRead('member', project.slug, channel, a.id);
    expect(first).toMatchObject({ readThrough: 2, unreadCount: 1, firstUnreadMessageId: b.id });
    expect(await app.advanceChannelRead('member', project.slug, channel, a.id)).toEqual(first);
    const foreign = await app.postMessage('owner', other, 'Elsewhere', 'foreign');
    for (const id of ['invented', foreign.id])
      await expect(
        app.advanceChannelRead('member', project.slug, channel, id),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      app.advanceChannelRead('outsider', project.slug, channel, b.id),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await Promise.all([
      app.advanceChannelRead('member', project.slug, channel, b.id),
      app.advanceChannelRead('member', project.slug, channel, a.id),
    ]);
    expect((await app.readChannelHistory(project.slug, channel, 'member')).readState).toMatchObject(
      { readThrough: 3, unreadCount: 0 },
    );
    expect(
      (await app.readChannelHistory(project.slug, channel, 'observer')).readState!.unreadCount,
    ).toBe(2);
    await deleteMessage(a.id);
    await expect(
      app.advanceChannelRead('member', project.slug, channel, a.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('reaches unread beyond the newest page and continues without skipping content', async () => {
    const saved = [];
    await setTime([beforeJoinId], 1000);
    for (let i = 0; i < 62; i++) {
      const m = await post('focus ' + i);
      await setTime([m.id], 2000 + i);
      saved.push(m);
    }
    const newest = await app.readChannelHistory(project.slug, channel, 'member');
    expect(newest.messages.map((m) => m.id)).not.toContain(saved[0]!.id);
    let page = await app.readChannelHistory(project.slug, channel, 'member', {
      focus: 'unread',
      limit: 7,
    });
    const ids = page.messages.map((m) => m.id);
    expect(ids[0]).toBe(saved[0]!.id);
    expect(page.hasOlder).toBe(true);
    while (page.hasNewer) {
      page = await app.readChannelHistory(project.slug, channel, 'member', {
        after: page.newerCursor!,
        limit: 7,
      });
      ids.push(...page.messages.map((m) => m.id));
    }
    expect(ids).toEqual(saved.map((m) => m.id));
    expect(page.readState!.unreadCount).toBe(62);
    await app.advanceChannelRead('member', project.slug, channel, saved.at(-1)!.id);
    const fallback = await app.readChannelHistory(project.slug, channel, 'member', {
      focus: 'unread',
    });
    expect(fallback.messages.map((m) => m.id)).toEqual(newest.messages.map((m) => m.id));
  });
  it('recomputes the exact first unread after deletion and never resets the arrival counter', async () => {
    const a = await post('First'),
      b = await post('Second');
    await deleteMessage(a.id);
    expect((await app.readChannelHistory(project.slug, channel, 'member')).readState).toMatchObject(
      { unreadCount: 1, firstUnreadMessageId: b.id },
    );
    const before = await app.readChannelHistory(project.slug, channel, 'owner', { limit: 100 });
    for (const m of before.messages) await deleteMessage(m.id, true);
    await deleteMessage(a.id, true);
    const empty = await app.readChannelHistory(project.slug, channel, 'member');
    expect(empty.messages).toEqual([]);
    expect(empty.arrivalCeiling).toBe(3);
    expect(empty.hasOlder).toBe(false);
    expect(empty.hasNewer).toBe(false);
    const next = await post('New after deletion');
    expect(
      (await app.readChannelHistory(project.slug, channel, 'member')).messages[0],
    ).toMatchObject({ id: next.id, arrivalPosition: 4 });
  });
  it('rechecks private/draft scope and revoked membership on every read and acknowledgement', async () => {
    const message = await post('Private');
    await visibility('PRIVATE');
    const page = await app.readChannelHistory(project.slug, channel, 'member', { limit: 1 });
    for (const viewer of [null, 'outsider']) {
      await expect(
        app.getScopedChannelMetadata(project.slug, channel, viewer),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(
        app.readChannelHistory(project.slug, channel, viewer, { before: 'invalid' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(app.listChannelUnread(project.slug, viewer)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
    const session = await app.signIn('member@history.invalid', password);
    await app.removeMember(session.token, project.id, 'member');
    await expect(
      app.readChannelHistory(project.slug, channel, 'member', { before: page.olderCursor! }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      app.advanceChannelRead('member', project.slug, channel, message.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await visibility('PUBLIC', true);
    await expect(app.readChannelHistory(project.slug, channel, 'outsider')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.readChannelHistory(project.slug, channel, 'owner')).messages).toHaveLength(2);
  });
  it('does not reset on duplicate joins or role changes; removal and rejoin start clean', async () => {
    const m = await post('Unread');
    await app.joinCommunity('member', project.id);
    const invite = await app.inviteToProject(
      'owner',
      project.id,
      'member@history.invalid',
      'OBSERVER',
    );
    await app.acceptInvite('member', invite.token);
    const link = await app.createProjectJoinLink('owner', project.id);
    await app.joinProjectByLink('member', link.token);
    const ownerSession = await app.signIn('owner@history.invalid', password);
    await app.reauthenticate(ownerSession.token, password);
    await app.setMemberRole(ownerSession.token, project.id, 'member', 'OBSERVER');
    expect((await app.readChannelHistory(project.slug, channel, 'member')).readState).toMatchObject(
      { readThrough: 1, unreadCount: 1 },
    );
    await app.advanceChannelRead('member', project.slug, channel, m.id);
    const memberSession = await app.signIn('member@history.invalid', password);
    await app.removeMember(memberSession.token, project.id, 'member');
    await post('While absent');
    await app.joinCommunity('member', project.id);
    expect((await app.readChannelHistory(project.slug, channel, 'member')).readState).toMatchObject(
      { readThrough: 3, unreadCount: 0 },
    );
    expect(await app.advanceChannelRead('member', project.slug, channel, m.id)).toMatchObject({
      readThrough: 3,
      unreadCount: 0,
    });
  });
  it.each(['community', 'invite', 'link', 'approval', 'builder-request', 'builder-grant'] as const)(
    'captures one clean baseline through %s admission',
    async (route) => {
      await post('Admission backlog');
      if (route === 'community') await app.joinCommunity('outsider', project.id);
      if (route === 'invite') {
        const inv = await app.inviteToProject(
          'owner',
          project.id,
          'outsider@history.invalid',
          'MEMBER',
        );
        await app.acceptInvite('outsider', inv.token);
      }
      if (route === 'link') {
        const link = await app.createProjectJoinLink('owner', project.id);
        await app.joinProjectByLink('outsider', link.token);
      }
      if (route === 'approval') {
        const request = await app.requestToJoin('outsider', project.id);
        const session = await app.signIn('owner@history.invalid', password);
        await app.approveJoinRequest(session.token, request.id);
      }
      if (route === 'builder-request') await app.requestBuilder('outsider', project.id);
      if (route === 'builder-grant') await app.grantBuilder('owner', project.id, 'outsider');
      expect((await app.readChannelHistory(project.slug, channel, 'outsider')).readState).toEqual({
        observedArrivalCeiling: 2,
        readThrough: 2,
        unreadCount: 0,
        firstUnreadMessageId: null,
      });
      const next = await post('After admission');
      expect(
        (await app.readChannelHistory(project.slug, channel, 'outsider')).readState,
      ).toMatchObject({ readThrough: 2, unreadCount: 1, firstUnreadMessageId: next.id });
    },
  );
  it('does not add arrival metadata to a nonce replay or consume unread on send', async () => {
    const existing = await post('Kept', 'same');
    const repeat = await post('Different retry body', 'same');
    expect(repeat).toEqual(existing);
    const before = (await app.readChannelHistory(project.slug, channel, 'member')).readState!;
    await app.postMessage('member', channel, 'Own message', 'own-retry');
    await app.postMessage('member', channel, 'Own retry', 'own-retry');
    const after = (await app.readChannelHistory(project.slug, channel, 'member')).readState!;
    expect(after).toMatchObject({
      readThrough: before.readThrough,
      unreadCount: before.unreadCount,
      firstUnreadMessageId: before.firstUnreadMessageId,
    });
    expect(after.observedArrivalCeiling).toBeGreaterThan(before.observedArrivalCeiling);
  });
});

describe.skipIf(process.env.TEST_PG === '1')('file history persistence and rollout', () => {
  it('hydrates legacy fixtures with a clean baseline once and preserves it through reload', async () => {
    const app = new MultiplayerApp();
    await app.createSeedUser({
      id: 'owner',
      email: 'owner@legacy.invalid',
      username: 'legacy_owner',
      displayName: 'Owner',
      password,
    });
    const p = await app.createSeedProject('owner', {
      slug: 'legacy',
      name: 'Legacy',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const c = (await app.loadProjectWorkspace(p.slug, 'owner')).channels[0]!.id;
    await app.postMessage('owner', c, 'Saved\nbody', 'legacy');
    const raw = structuredClone(app.db) as Partial<typeof app.db>;
    delete raw.projectMessageCounters;
    delete raw.messageArrivalPositions;
    delete raw.projectMemberReadBaselines;
    delete raw.channelReadStates;
    const hydrated = new MultiplayerApp(raw as typeof app.db);
    const first = await hydrated.readChannelHistory(p.slug, c, 'owner');
    expect(first.readState).toEqual({
      observedArrivalCeiling: 1,
      readThrough: 1,
      unreadCount: 0,
      firstUnreadMessageId: null,
    });
    expect(first.messages[0]!.body).toBe('Saved\nbody');
    const dir = await mkdtemp(path.join(tmpdir(), 'tanduna-history-persist-'));
    const file = path.join(dir, 'app.json');
    await persistDatabase(hydrated.db, file);
    const backed = await createFileBackedApp(file);
    const after = await backed.readChannelHistory(p.slug, c, 'owner');
    expect(after.readState).toEqual(first.readState);
    expect(backed.db.projectMembers[0]!.createdAt).toBe(app.db.projectMembers[0]!.createdAt);
    const saved = await backed.postMessage('owner', c, 'New', 'new');
    await backed.advanceChannelRead('owner', p.slug, c, saved.id);
    const reload = await createFileBackedApp(file);
    expect((await reload.readChannelHistory(p.slug, c, 'owner')).readState!.readThrough).toBe(2);
    expect(JSON.parse(await readFile(file, 'utf8')).channelReadStates).toHaveLength(1);
  });
  it('does not publish an acknowledgement when durable persistence fails', async () => {
    const app = new MultiplayerApp();
    for (const id of ['owner', 'member'])
      await app.createSeedUser({
        id,
        email: id + '@failure.invalid',
        username: 'failure_' + id,
        displayName: id,
        password,
      });
    const p = await app.createSeedProject('owner', {
      slug: 'failure',
      name: 'Failure',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const c = (await app.loadProjectWorkspace(p.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('member', p.id);
    const m = await app.postMessage('owner', c, 'Unread', 'failure');
    const before = (await app.readChannelHistory(p.slug, c, 'member')).readState;
    registerTaskPublicationPersistence(app, async () => {
      throw new Error('Synthetic disk failure');
    });
    await expect(app.advanceChannelRead('member', p.slug, c, m.id)).rejects.toThrow(
      'Synthetic disk failure',
    );
    expect(app.db.channelReadStates).toEqual([]);
    expect((await app.readChannelHistory(p.slug, c, 'member')).readState).toEqual(before);
  });
  it('serializes a durable acknowledgement with membership removal without reviving old state', async () => {
    const app = new MultiplayerApp();
    for (const id of ['owner', 'member'])
      await app.createSeedUser({
        id,
        email: id + '@race.invalid',
        username: 'race_' + id,
        displayName: id,
        password,
      });
    const p = await app.createSeedProject('owner', {
      slug: 'race',
      name: 'Race',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const c = (await app.loadProjectWorkspace(p.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('member', p.id);
    const m = await app.postMessage('owner', c, 'Unread', 'race');
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
      }),
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
    registerTaskPublicationPersistence(app, async (_snapshot, commit) => {
      entered();
      await held;
      commit();
    });
    const session = await app.signIn('member@race.invalid', password);
    const ack = app.advanceChannelRead('member', p.slug, c, m.id);
    await started;
    let removed = false;
    const removal = app.removeMember(session.token, p.id, 'member').then(() => {
      removed = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(removed).toBe(false);
    release();
    await Promise.all([ack, removal]);
    expect(app.db.channelReadStates).toEqual([]);
    expect(app.db.projectMemberReadBaselines.some((row) => row.userId === 'member')).toBe(false);
  });
});
