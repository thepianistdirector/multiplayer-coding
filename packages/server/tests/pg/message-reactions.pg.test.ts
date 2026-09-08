import { PgApp } from '../../src/pg/app.js';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { createTestApp, ownerTestPool, type TestApp } from '../helpers/test-app.js';
import type { Project } from '../../src/models.js';
describe.skipIf(process.env.TEST_PG !== '1')('native message reaction boundaries', () => {
  let app: TestApp, project: Project, channel: string, message: string;
  const pool = () => ownerTestPool()!;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'other'])
      await app.createSeedUser({
        id,
        email: id + '@reaction-pg.invalid',
        username: 'reaction_pg_' + id,
        displayName: id,
        password: 'reaction-pg-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'reaction-pg',
      name: 'Reactions',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('member', project.id);
    await app.joinCommunity('other', project.id);
    message = (await app.postMessage('owner', channel, 'Message', 'reaction-pg')).id;
  });
  afterAll(async () => {
    await ownerTestPool()?.end();
  });
  async function start(actor?: string) {
    const tx = await pool().connect();
    await tx.query('BEGIN');
    if (actor) {
      await tx.query('SET LOCAL ROLE app_user');
      await tx.query("SELECT set_config('app.user_id',$1,true)", [actor]);
    }
    return tx;
  }
  async function close(...txs: PoolClient[]) {
    for (const tx of txs) {
      await tx.query('ROLLBACK').catch(() => {});
      tx.release();
    }
  }
  async function blocked(waiter: PoolClient, holder: PoolClient) {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const result = await pool().query('SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS yes', [
        (waiter as PoolClient & { processID: number }).processID,
        (holder as PoolClient & { processID: number }).processID,
      ]);
      if (result.rows[0].yes) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error('Expected real blocker was not observed');
  }
  const set = (tx: PoolClient, active = true) =>
    tx.query('SELECT set_message_reaction($1,$2,$3,$4,$5)', [
      project.id,
      channel,
      message,
      'like',
      active,
    ]);
  it.each(['remove', 'downgrade'] as const)(
    'rechecks %s committed while membership lock waits',
    async (mode) => {
      const a = await start(),
        b = await start('member');
      let pending: Promise<unknown> | undefined;
      try {
        await a.query(
          mode === 'remove'
            ? "DELETE FROM project_members WHERE project_id=$1 AND user_id='member'"
            : "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id='member'",
          [project.id],
        );
        pending = set(b).catch((e) => e);
        await blocked(b, a);
        await a.query('COMMIT');
        expect(await pending).toMatchObject({ code: '42501' });
        expect((await pool().query('SELECT * FROM message_reactions')).rows).toEqual([]);
      } finally {
        await close(a, b);
        await pending;
      }
    },
  );
  it('holds authority through commit so later removal cannot retroactively change an admitted write', async () => {
    const a = await start('member'),
      b = await start();
    let pending: Promise<unknown> | undefined;
    try {
      await set(a);
      pending = b.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='member'", [
        project.id,
      ]);
      await blocked(b, a);
      await a.query('COMMIT');
      await pending;
      await b.query('COMMIT');
      expect(
        (await app.readChannelHistory(project.slug, channel, 'other')).reactionStates[0]!
          .reactions[0]!.count,
      ).toBe(1);
      await expect(
        app.setMessageReaction('member', project.slug, channel, message, 'like', false),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    } finally {
      await close(a, b);
      await pending;
    }
  });
  it('serializes concurrent native adds on the message without losing another actor', async () => {
    const a = await start('member'),
      b = await start('other');
    let pending: Promise<unknown> | undefined;
    try {
      await set(a);
      pending = set(b);
      await blocked(b, a);
      await a.query('COMMIT');
      await pending;
      await b.query('COMMIT');
      const state = (await app.readChannelHistory(project.slug, channel, 'member'))
        .reactionStates[0]!;
      expect(state.version).toBe(2);
      expect(state.reactions[0]).toMatchObject({ count: 2, viewerReacted: true });
    } finally {
      await close(a, b);
      await pending;
    }
  });
  it('does not reactivate a message soft-deleted while its row lock waits', async () => {
    const a = await start(),
      b = await start('member');
    let pending: Promise<unknown> | undefined;
    try {
      await a.query('UPDATE messages SET deleted_at=1 WHERE id=$1', [message]);
      pending = set(b).catch((e) => e);
      await blocked(b, a);
      await a.query('COMMIT');
      expect(await pending).toMatchObject({ code: 'P0002' });
    } finally {
      await close(a, b);
      await pending;
    }
  });
  it('rolls back native failure, bounds versions, cascades user counts and hard-deleted messages', async () => {
    const a = await start('member');
    try {
      await set(a);
      await a.query('ROLLBACK');
    } finally {
      a.release();
    }
    expect(
      (await app.readChannelHistory(project.slug, channel, null)).reactionStates[0]!.version,
    ).toBe(0);
    await app.setMessageReaction('member', project.slug, channel, message, 'like', true);
    await pool().query("DELETE FROM users WHERE id='member'");
    const state = (await app.readChannelHistory(project.slug, channel, 'owner')).reactionStates[0]!;
    expect(state.version).toBe(2);
    expect(state.reactions[0]!.count).toBe(0);
    await pool().query(
      'UPDATE message_reaction_versions SET version=9007199254740991 WHERE message_id=$1',
      [message],
    );
    await expect(
      app.setMessageReaction('other', project.slug, channel, message, 'like', true),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await pool().query('SELECT * FROM message_reactions')).rows).toEqual([]);
    await pool().query('DELETE FROM messages WHERE id=$1', [message]);
    expect((await pool().query('SELECT * FROM message_reaction_versions')).rows).toEqual([]);
  });
  it('batches 100 reaction states within the existing repeatable-read history snapshot', async () => {
    for (let i = 0; i < 99; i++)
      message = (await app.postMessage('owner', channel, 'Snapshot ' + i, 'snapshot-' + i)).id;
    const pgApp = app as PgApp;
    const connect = pgApp.pool.connect.bind(pgApp.pool);
    let aggregates = 0,
      injected = false;
    const connectSpy = vi.spyOn(pgApp.pool, 'connect').mockImplementationOnce((async () => {
      const tx = await connect();
      const query = tx.query.bind(tx);
      const querySpy = vi.spyOn(tx, 'query').mockImplementation((async (...args: unknown[]) => {
        const sql = String(args[0]);
        if (sql.includes('FROM messages m LEFT JOIN message_reaction_versions')) {
          aggregates++;
          const mutation = await start('other');
          try {
            await set(mutation);
            await mutation.query('COMMIT');
            injected = true;
          } finally {
            await close(mutation);
          }
        }
        const result = await (query as (...args: unknown[]) => Promise<unknown>)(...args);
        if (sql === 'COMMIT' || sql === 'ROLLBACK') querySpy.mockRestore();
        return result;
      }) as typeof tx.query);
      return tx;
    }) as typeof pgApp.pool.connect);
    try {
      const page = await app.readChannelHistory(project.slug, channel, 'member', { limit: 100 });
      expect(injected).toBe(true);
      expect(aggregates).toBe(1);
      expect(page.reactionStates).toHaveLength(100);
      expect(page.reactionStates.find((r) => r.messageId === message)!.version).toBe(0);
      const fresh = await app.readChannelHistory(project.slug, channel, 'member', { limit: 100 });
      expect(fresh.reactionStates.find((r) => r.messageId === message)!.version).toBe(1);
    } finally {
      connectSpy.mockRestore();
    }
  });
  it('rechecks organization downgrade while its authority row waits', async () => {
    const org = await app.createOrganization('owner', { name: 'Org', slug: 'reaction-native-org' });
    await pool().query('UPDATE projects SET organization_id=$1 WHERE id=$2', [org.id, project.id]);
    await pool().query(
      "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id='member'",
      [project.id],
    );
    await pool().query(
      "INSERT INTO org_members(organization_id,user_id,role) VALUES($1,'member','ORG_MEMBER')",
      [org.id],
    );
    const a = await start(),
      b = await start('member');
    let pending: Promise<unknown> | undefined;
    try {
      await a.query(
        "UPDATE org_members SET role='ORG_GUEST' WHERE organization_id=$1 AND user_id='member'",
        [org.id],
      );
      pending = set(b).catch((e) => e);
      await blocked(b, a);
      await a.query('COMMIT');
      expect(await pending).toMatchObject({ code: '42501' });
    } finally {
      await close(a, b);
      await pending;
    }
  });
  it('enforces direct table/helper ACLs, forced RLS, scoped FK and native actor input', async () => {
    const tx = await start('member');
    try {
      await expect(
        tx.query(
          'INSERT INTO message_reactions(message_id,project_id,channel_id,user_id,reaction_key) VALUES($1,$2,$3,$4,$5)',
          [message, project.id, channel, 'member', 'like'],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await close(tx);
    }
    const flags = await pool().query(
      "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid IN ('message_reactions'::regclass,'message_reaction_versions'::regclass)",
    );
    expect(flags.rows).toEqual([
      { relrowsecurity: true, relforcerowsecurity: true },
      { relrowsecurity: true, relforcerowsecurity: true },
    ]);
    const roles = await pool().query(
      "SELECT rolname FROM pg_roles WHERE rolname IN ('app_user','app_service','anon','authenticated','service_role')",
    );
    for (const { rolname } of roles.rows) {
      const acl = await pool().query(
        "SELECT has_table_privilege($1,'message_reactions','INSERT,UPDATE,DELETE') AS writes,has_function_privilege($1,'message_reaction_changed()','EXECUTE') AS helper,has_function_privilege($1,'set_message_reaction(text,text,text,text,boolean)','EXECUTE') AS mutation",
        [rolname],
      );
      expect(acl.rows[0]).toEqual({
        writes: false,
        helper: false,
        mutation: rolname === 'app_user',
      });
    }
    await expect(
      pool().query(
        "INSERT INTO message_reactions(message_id,project_id,channel_id,user_id,reaction_key) VALUES($1,'wrong',$2,'member','like')",
        [message, channel],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    const anon = await start();
    try {
      await anon.query('SET LOCAL ROLE app_user');
      await expect(set(anon)).rejects.toMatchObject({ code: '42501' });
    } finally {
      await close(anon);
    }
  });
});
