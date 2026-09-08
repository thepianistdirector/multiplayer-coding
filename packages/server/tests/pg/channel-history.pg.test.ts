import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import type { PoolClient } from 'pg';
import { createTestApp, ownerTestPool, type TestApp } from '../helpers/test-app.js';
import type { Project } from '../../src/models.js';

// Two real transactions plus pg_blocking_pids establish interleaving. A timeout
// only bounds failure; elapsed time alone is never the evidence for a lock.
describe.skipIf(process.env.TEST_PG !== '1')('Postgres channel arrival and read boundaries', () => {
  let app: TestApp, project: Project, channel: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'other', 'joining'])
      await app.createSeedUser({
        id,
        email: id + '@pg-history.invalid',
        username: 'pg_history_' + id,
        displayName: id,
        password: 'synthetic-history-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'pg-history',
      name: 'History',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('member', project.id);
    await app.joinCommunity('other', project.id);
  });
  afterAll(async () => {
    await ownerTestPool()?.end();
  });
  const pool = () => ownerTestPool()!;
  async function start(actor?: string): Promise<PoolClient> {
    const tx = await pool().connect();
    await tx.query('BEGIN');
    if (actor) {
      await tx.query('SET LOCAL ROLE app_user');
      await tx.query("SELECT set_config('app.user_id',$1,true)", [actor]);
    }
    return tx;
  }
  async function blocked(waiter: PoolClient, holder: PoolClient): Promise<void> {
    const w = (waiter as PoolClient & { processID: number }).processID,
      h = (holder as PoolClient & { processID: number }).processID;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const result = await pool().query<{ yes: boolean }>(
        'SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS yes',
        [w, h],
      );
      if (result.rows[0]!.yes) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error('Expected PostgreSQL blocker was not observed');
  }
  async function close(...transactions: PoolClient[]): Promise<void> {
    for (const tx of transactions) {
      await tx.query('ROLLBACK').catch(() => {});
      tx.release();
    }
  }
  const message = (tx: PoolClient, id: string, nonce = id) =>
    tx.query(
      "INSERT INTO messages(id,project_id,channel_id,author_user_id,author_type,body,created_at,nonce) VALUES($1,$2,$3,'owner','HUMAN',$1,1000,$4) ON CONFLICT(channel_id,nonce) DO NOTHING RETURNING arrival_position",
      [id, project.id, channel, nonce],
    );
  const join = (tx: PoolClient) =>
    tx.query(
      "INSERT INTO project_members(project_id,user_id,role,created_at) VALUES($1,'joining','MEMBER',1000) RETURNING message_join_position",
      [project.id],
    );

  it.each(['message-first', 'join-first'] as const)(
    'serializes %s using the same counter lock',
    async (order) => {
      const a = await start(),
        b = await start();
      let pending: Promise<unknown> | undefined;
      try {
        if (order === 'message-first') {
          expect((await message(a, 'held-message')).rows[0]!.arrival_position).toBe('1');
          pending = join(b);
          await blocked(b, a);
          await a.query('COMMIT');
          expect(
            ((await pending) as { rows: { message_join_position: string }[] }).rows[0]!
              .message_join_position,
          ).toBe('1');
        } else {
          expect((await join(a)).rows[0]!.message_join_position).toBe('0');
          pending = message(b, 'held-message');
          await blocked(b, a);
          await a.query('COMMIT');
          await pending;
        }
        await b.query('COMMIT');
        expect(
          (await app.readChannelHistory(project.slug, channel, 'joining')).readState,
        ).toMatchObject({
          readThrough: order === 'message-first' ? 1 : 0,
          unreadCount: order === 'message-first' ? 0 : 1,
        });
      } finally {
        await a.query('ROLLBACK').catch(() => {});
        await pending?.catch(() => {});
        await close(a, b);
      }
    },
  );
  it('rolls back an allocated arrival without raising a later join baseline', async () => {
    const a = await start(),
      b = await start();
    let pending: ReturnType<typeof join> | undefined;
    try {
      await message(a, 'rolled-back');
      pending = join(b);
      await blocked(b, a);
      await a.query('ROLLBACK');
      expect((await pending).rows[0]!.message_join_position).toBe('0');
      await b.query('COMMIT');
      const next = await app.postMessage('owner', channel, 'Committed', 'committed');
      const page = await app.readChannelHistory(project.slug, channel, 'joining');
      expect(page.messages).toMatchObject([{ id: next.id, arrivalPosition: 1 }]);
      expect(page.readState!.unreadCount).toBe(1);
    } finally {
      await a.query('ROLLBACK').catch(() => {});
      await pending?.catch(() => {});
      await close(a, b);
    }
  });
  it('resolves a concurrent nonce collision to one message without counting counter gaps', async () => {
    const a = await start(),
      b = await start();
    let pending: ReturnType<typeof message> | undefined;
    try {
      await message(a, 'nonce-first', 'shared');
      pending = message(b, 'nonce-second', 'shared');
      await blocked(b, a);
      await a.query('COMMIT');
      expect((await pending).rows).toEqual([]);
      await b.query('COMMIT');
      const page = await app.readChannelHistory(project.slug, channel, 'member');
      expect(page.messages).toMatchObject([{ id: 'nonce-first', arrivalPosition: 1 }]);
      expect(page.readState).toMatchObject({
        observedArrivalCeiling: 2,
        unreadCount: 1,
        readThrough: 0,
      });
    } finally {
      await a.query('ROLLBACK').catch(() => {});
      await pending?.catch(() => {});
      await close(a, b);
    }
  });
  it('holds membership during acknowledgement and cascades state before a clean rejoin', async () => {
    const m = await app.postMessage('owner', channel, 'Read me', 'read-me'),
      a = await start('member'),
      b = await start();
    let removal: Promise<unknown> | undefined;
    try {
      await a.query('SELECT advance_channel_read($1,$2,$3)', [project.id, channel, m.id]);
      removal = b.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='member'", [
        project.id,
      ]);
      await blocked(b, a);
      await a.query('COMMIT');
      await removal;
      await b.query('COMMIT');
      expect(
        (await pool().query("SELECT * FROM channel_read_states WHERE user_id='member'")).rows,
      ).toEqual([]);
      await app.postMessage('owner', channel, 'While absent', 'absent');
      await app.joinCommunity('member', project.id);
      expect(
        (await app.readChannelHistory(project.slug, channel, 'member')).readState,
      ).toMatchObject({ readThrough: 2, unreadCount: 0 });
    } finally {
      await a.query('ROLLBACK').catch(() => {});
      await removal?.catch(() => {});
      await close(a, b);
    }
  });
  it('cannot revive a membership when deletion wins the acknowledgement race', async () => {
    const m = await app.postMessage('owner', channel, 'Read me', 'read-me'),
      a = await start(),
      b = await start('member');
    let ack: Promise<{ code: string } | null> | undefined;
    try {
      await a.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='member'", [
        project.id,
      ]);
      ack = b.query('SELECT advance_channel_read($1,$2,$3)', [project.id, channel, m.id]).then(
        () => null,
        (error) => ({ code: error.code }),
      );
      await blocked(b, a);
      await a.query('COMMIT');
      expect(await ack).toEqual({ code: '42501' });
      await b.query('ROLLBACK');
      expect(
        (await pool().query("SELECT * FROM channel_read_states WHERE user_id='member'")).rows,
      ).toEqual([]);
    } finally {
      await a.query('ROLLBACK').catch(() => {});
      await ack;
      await close(a, b);
    }
  });
  it('enforces own read-state RLS, immutable positions, and native-only write grants', async () => {
    const m = await app.postMessage('owner', channel, 'Unread', 'unread');
    await app.advanceChannelRead('member', project.slug, channel, m.id);
    const tx = await start('other');
    try {
      expect((await tx.query('SELECT * FROM channel_read_states')).rows).toEqual([]);
    } finally {
      await close(tx);
    }
    for (const sql of [
      "INSERT INTO channel_read_states(project_id,user_id,channel_id,read_through,updated_at) VALUES($1,'other',$2,100,1)",
      'UPDATE channel_read_states SET read_through=100 WHERE project_id=$1 AND channel_id=$2',
      'UPDATE project_message_counters SET last_position=100 WHERE project_id=$1 AND $2::text IS NOT NULL',
    ]) {
      const actor = await start('other');
      try {
        await expect(actor.query(sql, [project.id, channel])).rejects.toMatchObject({
          code: '42501',
        });
      } finally {
        await close(actor);
      }
    }
    await expect(
      pool().query('UPDATE messages SET arrival_position=100 WHERE id=$1', [m.id]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool().query(
        "UPDATE project_members SET message_join_position=100 WHERE project_id=$1 AND user_id='member'",
        [project.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    const grants = await pool().query(
      "SELECT has_table_privilege('app_service','channel_read_states','SELECT') AS service_read,has_function_privilege('app_user','channel_history_message_insert()','EXECUTE') AS allocator,has_function_privilege('app_user','advance_channel_read(text,text,text)','EXECUTE') AS acknowledge",
    );
    expect(grants.rows[0]).toEqual({ service_read: false, allocator: false, acknowledge: true });
    await pool().query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [project.id]);
    const anonymous = await start('joining');
    try {
      expect((await anonymous.query('SELECT * FROM project_message_counters')).rows).toEqual([]);
      expect((await anonymous.query('SELECT * FROM channel_read_states')).rows).toEqual([]);
    } finally {
      await close(anonymous);
    }
  });

  it('rehearses populated rollout transactionally, strips default grants, and supports old inserts', async () => {
    await app.postMessage('owner', channel, 'Existing 1', 'existing-1');
    await app.postMessage('owner', channel, 'Existing 2', 'existing-2');
    const tx = await start(),
      oldWriter = await start();
    let pending: ReturnType<typeof message> | undefined;
    const original = (
      await pool().query(
        'SELECT id,body,created_at FROM messages ORDER BY created_at,id COLLATE "C"',
      )
    ).rows;
    try {
      await tx.query(`DROP TABLE channel_read_states; DROP TRIGGER channel_history_message_insert ON messages; DROP TRIGGER channel_history_member_insert ON project_members; DROP TRIGGER channel_history_message_immutable ON messages; DROP TRIGGER channel_history_member_immutable ON project_members;
        DROP FUNCTION advance_channel_read(text,text,text),channel_history_message_insert(),channel_history_member_insert(),channel_history_message_immutable(),channel_history_member_immutable();
        DROP TABLE project_message_counters; ALTER TABLE messages DROP COLUMN arrival_position; ALTER TABLE project_members DROP COLUMN message_join_position;
        DROP INDEX messages_history_page; ALTER TABLE channels DROP CONSTRAINT channels_id_project_unique;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO app_service;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app_service;`);
      await tx.query(
        await readFile(
          new URL('../../../db/migrations/0051_channel_history.sql', import.meta.url),
          'utf8',
        ),
      );
      expect(
        (await tx.query('SELECT DISTINCT message_join_position FROM project_members')).rows,
      ).toEqual([{ message_join_position: '2' }]);
      expect(
        (await tx.query('SELECT id,body,created_at FROM messages ORDER BY arrival_position')).rows,
      ).toEqual(original);
      const acl = await tx.query(
        "SELECT has_table_privilege('app_service','channel_read_states','SELECT') AS read,has_table_privilege('app_service','project_message_counters','UPDATE') AS write,has_function_privilege('app_service','advance_channel_read(text,text,text)','EXECUTE') AS execute",
      );
      expect(acl.rows[0]).toEqual({ read: false, write: false, execute: false });
      expect((await message(tx, 'old-insert')).rows[0]!.arrival_position).toBe('3');
      expect((await join(tx)).rows[0]!.message_join_position).toBe('3');
      pending = message(oldWriter, 'writer-during-cutover');
      await blocked(oldWriter, tx);
      await tx.query('ROLLBACK');
      expect((await pending).rows[0]!.arrival_position).toBe('3');
      await oldWriter.query('COMMIT');
    } finally {
      await tx.query('ROLLBACK').catch(() => {});
      await pending?.catch(() => {});
      await close(tx, oldWriter);
    }
    expect(
      (await app.readChannelHistory(project.slug, channel, 'member')).readState!.unreadCount,
    ).toBe(3);
  });
});
