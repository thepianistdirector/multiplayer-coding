import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import { MultiplayerApp } from '../src/app.js';
import { MESSAGE_REACTION_PRESETS, type MessageReactionKey } from '../src/message-reactions.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import type { Project } from '../src/models.js';
afterAll(async () => {
  await ownerTestPool()?.end();
});
describe('persisted bounded message reactions', () => {
  let app: TestApp, project: Project, channel: string, other: string, message: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'other', 'outsider'])
      await app.createSeedUser({
        id,
        email: id + '@reactions.invalid',
        username: 'reactions_' + id,
        displayName: id,
        password: 'reaction-fixture-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'reactions',
      name: 'Reactions',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const workspace = await app.loadProjectWorkspace(project.slug, 'owner');
    channel = workspace.channels[0]!.id;
    other = workspace.channels[1]!.id;
    await app.joinCommunity('member', project.id);
    await app.joinCommunity('other', project.id);
    message = (await app.postMessage('owner', channel, 'Exact\n\nmessage', 'reaction-message')).id;
  });
  const set = (actor = 'member', key: MessageReactionKey = 'like', active = true) =>
    app.setMessageReaction(actor, project.slug, channel, message, key, active);
  const history = (actor: string | null = 'member') =>
    app.readChannelHistory(project.slug, channel, actor);
  async function role(value: 'OBSERVER' | 'SPONSOR' | 'MEMBER') {
    if (app instanceof MultiplayerApp)
      app.db.projectMembers.find((m) => m.projectId === project.id && m.userId === 'member')!.role =
        value;
    else
      await ownerTestPool()!.query(
        'UPDATE project_members SET role=$1 WHERE project_id=$2 AND user_id=$3',
        [value, project.id, 'member'],
      );
  }
  it('starts empty; six explicit sets are idempotent and preserve unrelated state', async () => {
    const before = await history();
    expect(before.canReact).toBe(true);
    expect(before.reactionStates[0]).toEqual({
      messageId: message,
      version: 0,
      reactions: MESSAGE_REACTION_PRESETS.map(({ key }) => ({
        key,
        count: 0,
        viewerReacted: false,
      })),
    });
    let version = 0;
    for (const { key } of MESSAGE_REACTION_PRESETS) {
      const added = await set('member', key);
      expect(added.version).toBe(++version);
      expect(added.reactions.find((r) => r.key === key)).toEqual({
        key,
        count: 1,
        viewerReacted: true,
      });
      expect(await set('member', key)).toEqual(added);
      const removed = await set('member', key, false);
      expect(removed.version).toBe(++version);
      expect(await set('member', key, false)).toEqual(removed);
    }
    const after = await history();
    expect({ ...after, reactionStates: before.reactionStates }).toEqual(before);
  });
  it('retains concurrent users and serializes repeated/opposite intent with authoritative mine', async () => {
    await Promise.all([set(), set('other'), set()]);
    const state = (await history()).reactionStates[0]!;
    expect(state.version).toBe(2);
    expect(state.reactions[0]).toEqual({ key: 'like', count: 2, viewerReacted: true });
    await Promise.all([set('member', 'like', false), set('member', 'like', true)]);
    const end = await set();
    expect(end.reactions[0]).toEqual({ key: 'like', count: 2, viewerReacted: true });
    expect((await history(null)).reactionStates[0]!.reactions[0]).toEqual({
      key: 'like',
      count: 2,
      viewerReacted: false,
    });
    expect((await history(null)).canReact).toBe(false);
    expect(JSON.stringify(state)).not.toContain('userId');
  });
  it('rejects malformed input, nonmembers, observer/sponsor and cross-channel targets', async () => {
    for (const key of ['', '💡', 'LIKE', 'x'.repeat(500), null])
      await expect(set('member', key as MessageReactionKey)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    for (const active of [null, 0, 'true'])
      await expect(set('member', 'like', active as unknown as boolean)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    for (const id of ['', 'x'.repeat(301)])
      await expect(
        app.setMessageReaction('member', project.slug, channel, id, 'like', true),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(set('outsider')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    for (const value of ['OBSERVER', 'SPONSOR'] as const) {
      await role(value);
      expect((await history()).canReact).toBe(false);
      await expect(set()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    await role('MEMBER');
    await expect(
      app.setMessageReaction('member', project.slug, other, message, 'like', true),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('hides deleted and private/draft targets and revokes writes after leaving', async () => {
    await set();
    if (app instanceof MultiplayerApp)
      app.db.projectMembers = app.db.projectMembers.filter((m) => m.userId !== 'member');
    else await ownerTestPool()!.query("DELETE FROM project_members WHERE user_id='member'");
    await expect(set()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await history()).reactionStates[0]!.reactions[0]!.count).toBe(1);
    for (const [visibility, status] of [
      ['PRIVATE', 'ACTIVE'],
      ['PUBLIC', 'DRAFT'],
    ] as const) {
      if (app instanceof MultiplayerApp) {
        Object.assign(
          app.db.projects.find((p) => p.id === project.id)!,
          { visibility, status },
        );
      } else
        await ownerTestPool()!.query('UPDATE projects SET visibility=$1,status=$2 WHERE id=$3', [
          visibility,
          status,
          project.id,
        ]);
      await expect(history('outsider')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(set('outsider')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    if (app instanceof MultiplayerApp) app.db.messages.find((m) => m.id === message)!.deletedAt = 1;
    else await ownerTestPool()!.query('UPDATE messages SET deleted_at=1 WHERE id=$1', [message]);
    expect((await history('owner')).reactionStates).toEqual([]);
    await expect(set('owner')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('unions organization channel.write only for actual current project members', async () => {
    const org = await app.createOrganization('owner', {
      name: 'Reaction org',
      slug: 'reaction-org',
    });
    if (app instanceof MultiplayerApp)
      app.db.projects.find((p) => p.id === project.id)!.organizationId = org.id;
    else
      await ownerTestPool()!.query('UPDATE projects SET organization_id=$1 WHERE id=$2', [
        org.id,
        project.id,
      ]);
    await role('OBSERVER');
    for (const orgRole of [
      'ORG_GUEST',
      'ORG_BILLING_ADMIN',
      'ORG_MEMBER',
      'ORG_ADMIN',
      'ORG_OWNER',
    ] as const) {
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
      const allowed = ['ORG_MEMBER', 'ORG_ADMIN', 'ORG_OWNER'].includes(orgRole);
      expect((await history()).canReact).toBe(allowed);
      if (allowed) expect((await set()).reactions[0]!.viewerReacted).toBe(true);
      else await expect(set()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect((await history('outsider')).canReact).toBe(false);
      await expect(set('outsider')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
  });
  it('returns only exactly the bounded 100 message states', async () => {
    if (app instanceof MultiplayerApp) app.db.messages.find((m) => m.id === message)!.createdAt = 1;
    else await ownerTestPool()!.query('UPDATE messages SET created_at=1 WHERE id=$1', [message]);
    for (let i = 0; i < 104; i++) await app.postMessage('owner', channel, 'page ' + i, 'page-' + i);
    await set();
    const page = await app.readChannelHistory(project.slug, channel, 'member', { limit: 100 });
    expect(page.reactionStates.map((r) => r.messageId)).toEqual(page.messages.map((m) => m.id));
    expect(page.reactionStates).toHaveLength(100);
    expect(page.reactionStates.every((r) => r.reactions.length === 6 && r.version === 0)).toBe(
      true,
    );
  });
  it.skipIf(process.env.TEST_PG === '1')(
    'hydrates legacy fixtures and persists confirmed state across reloads',
    async () => {
      if (!(app instanceof MultiplayerApp)) return;
      const legacy = { ...app.db };
      delete (legacy as Partial<typeof legacy>).messageReactions;
      delete (legacy as Partial<typeof legacy>).messageReactionVersions;
      const hydrated = new MultiplayerApp(legacy);
      expect(
        (await hydrated.readChannelHistory(project.slug, channel, 'member')).reactionStates[0]!
          .version,
      ).toBe(0);
      const file = path.join(await mkdtemp(path.join(tmpdir(), 'reaction-fixture-')), 'db.json');
      await persistDatabase(app.db, file);
      app = await createFileBackedApp(file);
      const saved = await set();
      expect(JSON.parse(await readFile(file, 'utf8')).messageReactionVersions).toEqual([
        { messageId: message, version: 1 },
      ]);
      app = await createFileBackedApp(file);
      expect((await history()).reactionStates[0]).toEqual(saved);
      expect(await set()).toEqual(saved);
    },
  );
  it.skipIf(process.env.TEST_PG === '1').each(['remove', 'downgrade'] as const)(
    'serializes file %s behind a staged reaction persistence commit',
    async (mode) => {
      if (!(app instanceof MultiplayerApp)) return;
      const session = await app.signIn('owner@reactions.invalid', 'reaction-fixture-password');
      await app.reauthenticate(session.token, 'reaction-fixture-password');
      let entered!: () => void, release!: () => void;
      const started = new Promise<void>((r) => {
          entered = r;
        }),
        held = new Promise<void>((r) => {
          release = r;
        });
      registerTaskPublicationPersistence(app, async (_snapshot, commit) => {
        entered();
        await held;
        commit();
      });
      const pending = set();
      await started;
      let changed = false;
      const revoke = (
        mode === 'remove'
          ? app.removeMember(session.token, project.id, 'member')
          : app.setMemberRole(session.token, project.id, 'member', 'OBSERVER')
      ).then(() => {
        changed = true;
      });
      await new Promise((r) => setImmediate(r));
      expect(changed).toBe(false);
      release();
      await Promise.all([pending, revoke]);
      await expect(set('member', 'like', false)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect((await history('owner')).reactionStates[0]!.reactions[0]!.count).toBe(1);
    },
  );
  it.skipIf(process.env.TEST_PG === '1')(
    'does not commit file memory after persistence rejection and retries the same intent',
    async () => {
      if (!(app instanceof MultiplayerApp)) return;
      const before = structuredClone(app.db);
      registerTaskPublicationPersistence(app, async () => {
        throw new Error('disk failure');
      });
      await expect(set()).rejects.toThrow('disk failure');
      expect(app.db).toEqual(before);
      registerTaskPublicationPersistence(app, async (_snapshot, commit) => commit());
      expect((await set()).version).toBe(1);
    },
  );
});
