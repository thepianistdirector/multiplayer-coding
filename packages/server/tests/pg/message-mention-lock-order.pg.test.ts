import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { createTestApp, ownerTestPool, type TestApp } from '../helpers/test-app.js';
import type { Project } from '../../src/models.js';

describe.skipIf(process.env.TEST_PG !== '1')('project-before-arrival message lock order', () => {
  let app: TestApp, project: Project, channel: string, root: string;
  const pool = () => ownerTestPool()!;
  const barrierKey = 17441828;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'alice'])
      await app.createSeedUser({
        id,
        username: id,
        email: `${id}@mention-lock.invalid`,
        displayName: id,
        password: 'mention-lock-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'mention-lock-order',
      name: 'Lock order',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('alice', project.id);
    root = (await app.postMessage('owner', channel, 'Original root', 'root')).id;
    await app.setThreadSubscription('alice', project.slug, root, true);
    // Alphabetical trigger order places this AFTER arrival allocation but BEFORE
    // insertion/FK KEY SHARE checks. The barrier is only a task-local test fixture.
    await pool().query(
      `CREATE FUNCTION public.test_message_lock_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN IF NEW.nonce='paused-first' THEN PERFORM pg_advisory_xact_lock(${barrierKey}); END IF; RETURN NEW; END $$; CREATE TRIGGER z_test_message_lock_order BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION test_message_lock_order()`,
    );
  });
  afterEach(async () => {
    await pool().query(
      'DROP TRIGGER IF EXISTS z_test_message_lock_order ON messages; DROP FUNCTION IF EXISTS test_message_lock_order()',
    );
  });
  afterAll(async () => {
    await pool().end();
  });
  async function start() {
    const tx = await pool().connect();
    await tx.query('BEGIN; SET LOCAL ROLE app_user');
    await tx.query("SELECT set_config('app.user_id','owner',true)");
    return tx;
  }
  async function blocked(waiter: PoolClient, holder: PoolClient) {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const r = await pool().query('SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS blocked', [
        (waiter as PoolClient & { processID: number }).processID,
        (holder as PoolClient & { processID: number }).processID,
      ]);
      if (r.rows[0].blocked) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error('Expected actual PostgreSQL lock blocker');
  }
  function post(tx: PoolClient, kind: 'plain' | 'mention' | 'reply', nonce: string) {
    if (kind === 'reply')
      return tx.query('SELECT * FROM post_thread_reply($1,$2,$3,$4,$5,$6)', [
        project.id,
        root,
        nonce,
        'A thread reply',
        nonce,
        100,
      ]);
    return tx.query(
      "INSERT INTO messages(id,project_id,channel_id,author_user_id,author_type,body,nonce,created_at) VALUES($1,$2,$3,'owner','HUMAN',$4,$1,100) RETURNING id",
      [nonce, project.id, channel, kind === 'mention' ? '@alice' : 'A plain message'],
    );
  }
  async function committed(tx: PoolClient, operation: ReturnType<typeof post>) {
    try {
      const result = await operation;
      await tx.query('COMMIT');
      return { ok: true as const, rows: result.rows };
    } catch (error) {
      await tx.query('ROLLBACK');
      return { ok: false as const, code: (error as { code?: string }).code };
    }
  }
  it.each([
    ['plain', 'mention'],
    ['plain', 'reply'],
    ['mention', 'plain'],
    ['reply', 'plain'],
  ] as const)(
    'commits %s then %s without counter-to-project inversion',
    async (firstKind, secondKind) => {
      const barrier = await pool().connect();
      await barrier.query('BEGIN');
      await barrier.query('SELECT pg_advisory_xact_lock($1)', [barrierKey]);
      const first = await start(),
        second = await start();
      let firstResult: ReturnType<typeof committed> | undefined,
        secondResult: ReturnType<typeof committed> | undefined;
      let enteredCounter = false;
      try {
        firstResult = committed(first, post(first, firstKind, 'paused-first'));
        await blocked(first, barrier);
        secondResult = committed(second, post(second, secondKind, 'following'));
        await blocked(second, first);
        // The waiter must stop at the project row, before even taking the counter's
        // table write lock. On R1 a plain writer bypasses that ordering and can form
        // a real FK/project cycle when the late barrier is released.
        enteredCounter = (
          await pool().query(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND relation='public.project_message_counters'::regclass AND mode='RowExclusiveLock') AS entered",
            [(second as PoolClient & { processID: number }).processID],
          )
        ).rows[0].entered;
        await barrier.query('COMMIT');
        const results = await Promise.all([firstResult, secondResult]);
        expect(results).toEqual([
          { ok: true, rows: expect.any(Array) },
          { ok: true, rows: expect.any(Array) },
        ]);
        expect(enteredCounter).toBe(false);
        expect(
          (
            await pool().query(
              'SELECT arrival_position FROM messages WHERE project_id=$1 ORDER BY arrival_position',
              [project.id],
            )
          ).rows,
        ).toEqual([
          { arrival_position: '1' },
          { arrival_position: '2' },
          { arrival_position: '3' },
        ]);
        const inbox = (await app.queryInbox('alice')).items;
        expect(inbox).toHaveLength(1);
        expect(inbox[0]?.category).toBe(
          firstKind === 'mention' || secondKind === 'mention' ? 'MENTION' : 'REPLY',
        );
      } finally {
        await barrier.query('ROLLBACK');
        await Promise.all([firstResult, secondResult]);
        for (const tx of [first, second, barrier]) {
          await tx.query('ROLLBACK');
          tx.release();
        }
      }
    },
  );
});
