import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { createTestApp, ownerTestPool, type TestApp } from '../helpers/test-app.js';
import { mentionCorpus } from '../helpers/mention-corpus.js';
import { mentionCandidates } from '../../src/message-mentions.js';
import type { Message, Project } from '../../src/models.js';

describe.skipIf(process.env.TEST_PG !== '1')('native mention authority and parser parity', () => {
  let app: TestApp, project: Project, channel: string, root: Message;
  const pool = () => ownerTestPool()!;
  const reader = `mention_reader_${randomUUID().replaceAll('-', '')}`;
  const inheritor = `mention_inherited_${randomUUID().replaceAll('-', '')}`;
  let sharedRoles: unknown[];
  const sharedState = async () =>
    (
      await pool().query(
        "SELECT rolname,rolconfig,rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname IN ('app_user','app_service') ORDER BY rolname",
      )
    ).rows;
  beforeAll(async () => {
    app = await createTestApp();
    sharedRoles = await sharedState();
    await pool().query(
      `CREATE ROLE "${reader}" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS; CREATE ROLE "${inheritor}" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS; GRANT "${reader}" TO "${inheritor}"`,
    );
    await pool().query(
      `GRANT USAGE ON SCHEMA public TO "${reader}"; GRANT SELECT ON public.messages,public.message_mentions,public.projects,public.users,public.invites,public.org_members,public.project_members,public.notifications TO "${reader}"; GRANT UPDATE,DELETE ON public.notifications TO "${reader}"`,
    );
    await pool().query(
      `GRANT EXECUTE ON FUNCTION public.current_app_user(),public.can_view_project(text),public.can_read_project_content(text),public.is_project_member(text),public.is_org_member(text),public.is_platform_admin(),public.invite_is_live(bigint,bigint,bigint,bigint,text),public.has_matching_project_invite(text,text) TO "${reader}"`,
    );
  });
  afterAll(async () => {
    try {
      await pool().query(
        `DROP OWNED BY "${inheritor}"; DROP ROLE "${inheritor}"; DROP OWNED BY "${reader}"; DROP ROLE "${reader}"`,
      );
      expect(await sharedState()).toEqual(sharedRoles);
    } finally {
      await pool().end();
    }
  });
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'alice', 'bob', 'outsider'])
      await app.createSeedUser({
        id,
        email: `${id}@mention-pg.invalid`,
        username: id,
        displayName: id,
        password: 'mentions-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'mention-pg',
      name: 'Mentions',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
    await app.joinCommunity('alice', project.id);
    await app.joinCommunity('bob', project.id);
    root = await app.postMessage('owner', channel, 'Root', 'root');
  });
  async function start(actor: string | null = 'owner', role = 'app_user') {
    const tx = await pool().connect();
    await tx.query('BEGIN');
    await tx.query(`SET LOCAL ROLE "${role}"`);
    await tx.query("SELECT set_config('app.user_id',$1,true)", [actor ?? '']);
    return tx;
  }
  async function close(...txs: PoolClient[]) {
    for (const tx of txs) {
      await tx.query('ROLLBACK');
      tx.release();
    }
  }
  async function asRole(role: string, actor: string | null, sql: string, params: unknown[] = []) {
    const tx = await start(actor, role);
    try {
      return (await tx.query(sql, params)).rows;
    } finally {
      await close(tx);
    }
  }
  const insert = (tx: PoolClient, id: string, body = '@alice', actor = 'owner') =>
    tx.query(
      "INSERT INTO messages(id,project_id,channel_id,author_user_id,author_type,body,nonce,created_at) VALUES($1,$2,$3,$4,'HUMAN',$5,$1,100) RETURNING id",
      [id, project.id, channel, actor, body],
    );
  const counts = async () =>
    (
      await pool().query(
        'SELECT (SELECT count(*)::int FROM messages) AS messages,(SELECT count(*)::int FROM message_mentions) AS mentions,(SELECT count(*)::int FROM notifications WHERE mention_message_id IS NOT NULL) AS notifications,(SELECT last_position FROM project_message_counters WHERE project_id=$1)::int AS arrival',
        [project.id],
      )
    ).rows[0];
  async function blocked(waiter: PoolClient, holder: PoolClient) {
    const until = Date.now() + 2000;
    while (Date.now() < until) {
      const row = (
        await pool().query('SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS blocked', [
          (waiter as PoolClient & { processID: number }).processID,
          (holder as PoolClient & { processID: number }).processID,
        ])
      ).rows[0];
      if (row.blocked) return;
      await new Promise((r) => setImmediate(r));
    }
    throw new Error('Expected actual lock wait');
  }
  it('matches the JavaScript parser and exact UTF-16 offsets for the full corpus', async () => {
    for (const [body] of mentionCorpus) {
      const rows = (
        await pool().query(
          'SELECT start_utf16 AS start,end_utf16 AS "end",username FROM message_mention_candidates($1)',
          [body],
        )
      ).rows;
      expect(rows, body).toEqual(mentionCandidates(body));
      const m = await app.postMessage('owner', channel, body, randomUUID());
      expect(m.mentions?.map((x) => body.slice(x.start, x.end))).toEqual(
        mentionCandidates(body)
          .filter((c) => ['alice', 'bob'].includes(c.username))
          .map((c) => body.slice(c.start, c.end)),
      );
    }
  });
  it('rejects forged occurrence inserts, typed notifications and detached immutable targets', async () => {
    const m = await app.postMessage('owner', channel, '@alice', 'saved');
    const n = (await app.queryInbox('alice', { category: 'MENTION' })).items[0]!;
    for (const [sql, args] of [
      [
        "INSERT INTO message_mentions(message_id,project_id,channel_id,start_utf16,end_utf16,user_id,username) VALUES($1,$2,$3,0,6,'bob','alice')",
        [m.id, project.id, channel],
      ],
      [
        "INSERT INTO notifications(id,user_id,title,body,read,category,mention_message_id,target_url,created_at) VALUES('forged','alice','x','x',false,'MENTION',$1,'/bad',1)",
        [m.id],
      ],
      ['UPDATE notifications SET mention_message_id=NULL WHERE id=$1', [n.id]],
      ["UPDATE notifications SET target_url='/bad' WHERE id=$1", [n.id]],
      ["UPDATE message_mentions SET username='bob' WHERE message_id=$1", [m.id]],
    ] as Array<[string, unknown[]]>)
      await expect(asRole('app_user', 'alice', sql, args)).rejects.toMatchObject({
        code: expect.stringMatching(/42501|23514/),
      });
    await expect(
      asRole(
        'app_user',
        'alice',
        "INSERT INTO messages(id,project_id,channel_id,author_user_id,author_type,body,nonce,created_at) VALUES('spoof',$1,$2,'owner','HUMAN','@bob','spoof',1)",
        [project.id, channel],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await counts()).notifications).toBe(1);
  });
  it('denies a forged channel/project combination and an observer direct writer', async () => {
    const other = await app.createSeedProject('owner', {
      slug: 'other-mentions',
      name: 'Other',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PRIVATE',
      kind: 'OPEN_SOURCE',
    });
    const otherChannel = (await app.loadProjectWorkspace(other.slug, 'owner')).channels[0]!.id;
    const sql =
      "INSERT INTO messages(id,project_id,channel_id,author_user_id,author_type,body,nonce,created_at) VALUES($1,$2,$3,$4,'HUMAN','@alice',$1,100)";
    await expect(
      asRole('app_user', 'owner', sql, ['mismatch', project.id, otherChannel, 'owner']),
    ).rejects.toMatchObject({ code: 'P0002' });
    await pool().query(
      "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id='bob'",
      [project.id],
    );
    await expect(
      asRole('app_user', 'bob', sql, ['observer', project.id, channel, 'bob']),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await counts()).messages).toBe(1);
  });
  it('invalidates direct actor body updates atomically and rolls invalidation back with the update', async () => {
    const m = await app.postMessage('owner', channel, '@alice', 'saved');
    const before = await counts();
    const tx = await start();
    try {
      await tx.query("UPDATE messages SET body='@bob' WHERE id=$1", [m.id]);
      expect(
        (await tx.query('SELECT * FROM message_mentions WHERE message_id=$1', [m.id])).rows,
      ).toEqual([]);
      expect(
        (await tx.query('SELECT * FROM notifications WHERE mention_message_id=$1', [m.id])).rows,
      ).toEqual([]);
    } finally {
      await close(tx);
    }
    expect(await counts()).toEqual(before);
    const commit = await start();
    try {
      await commit.query("UPDATE messages SET body='@bob' WHERE id=$1", [m.id]);
      await commit.query('COMMIT');
    } finally {
      commit.release();
    }
    expect((await app.readMessageThread(project.slug, m.id, 'owner')).root).toMatchObject({
      body: '@bob',
      mentions: [],
    });
    expect((await counts()).notifications).toBe(0);
    expect((await counts()).mentions).toBe(0);
  });
  it.each(['occurrence', 'notification'] as const)(
    'rolls back message, arrival, mentions and fan-out on %s failure',
    async (surface) => {
      const table = surface === 'occurrence' ? 'message_mentions' : 'notifications';
      const predicate = surface === 'occurrence' ? 'true' : 'NEW.mention_message_id IS NOT NULL';
      const before = await counts();
      await pool().query(
        `CREATE FUNCTION test_mention_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF ${predicate} THEN RAISE EXCEPTION 'Synthetic mention failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_mention_failure BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION test_mention_failure()`,
      );
      try {
        await expect(app.postMessage('owner', channel, '@alice', 'failure')).rejects.toThrow(
          'Synthetic mention failure',
        );
        await expect(
          app.postThreadReply('owner', project.slug, root.id, '@alice', 'failure-reply'),
        ).rejects.toThrow('Synthetic mention failure');
        expect(await counts()).toEqual(before);
      } finally {
        await pool().query(
          `DROP TRIGGER test_mention_failure ON ${table}; DROP FUNCTION test_mention_failure()`,
        );
      }
      expect((await app.postMessage('owner', channel, '@alice', 'failure')).mentions).toHaveLength(
        1,
      );
    },
  );
  it('rechecks the actor after admission waits on a membership removal', async () => {
    const holder = await pool().connect();
    await holder.query('BEGIN');
    const waiter = await start('alice');
    let pending: Promise<unknown> | undefined;
    try {
      await holder.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='alice'", [
        project.id,
      ]);
      pending = insert(waiter, 'removed', '@bob', 'alice');
      const result = pending.catch((e) => e);
      await blocked(waiter, holder);
      await holder.query('COMMIT');
      expect(await result).toMatchObject({ code: '42501' });
    } finally {
      await close(waiter);
      await holder.query('ROLLBACK');
      holder.release();
    }
    expect((await counts()).messages).toBe(1);
  });
  it('freezes recipient eligibility before commit and hides the event after the waiting removal commits', async () => {
    const holder = await start();
    const waiter = await pool().connect();
    await waiter.query('BEGIN');
    let pending: Promise<unknown> | undefined;
    try {
      await insert(holder, 'waited');
      pending = waiter.query(
        "DELETE FROM project_members WHERE project_id=$1 AND user_id='alice'",
        [project.id],
      );
      await blocked(waiter, holder);
      await holder.query('COMMIT');
      await pending;
      await waiter.query('COMMIT');
    } finally {
      await close(holder);
      await waiter.query('ROLLBACK');
      waiter.release();
    }
    expect((await counts()).notifications).toBe(1);
    expect((await app.queryInbox('alice', { category: 'MENTION' })).items).toEqual([]);
  });
  it.each(['PRIVATE', 'UNLISTED', 'PUBLIC'] as const)(
    'enforces %s metadata and Inbox visibility for direct and inherited reader roles',
    async (visibility) => {
      const reply = await app.postThreadReply(
        'owner',
        project.slug,
        root.id,
        '@alice @outsider',
        'reader',
      );
      await pool().query('UPDATE projects SET visibility=$1 WHERE id=$2', [visibility, project.id]);
      for (const role of ['app_user', reader, inheritor]) {
        const read = (actor: string | null) =>
          asRole(
            role,
            actor,
            'SELECT username FROM message_mentions WHERE message_id=$1 ORDER BY start_utf16',
            [reply.id],
          );
        expect(await read('alice')).toHaveLength(2);
        expect(await read(null)).toHaveLength(visibility === 'PUBLIC' ? 2 : 0);
        expect(await read('outsider')).toHaveLength(visibility === 'PUBLIC' ? 2 : 0);
        expect(
          await asRole(role, 'alice', 'SELECT id FROM notifications WHERE mention_message_id=$1', [
            reply.id,
          ]),
        ).toHaveLength(1);
        expect(
          await asRole(
            role,
            'outsider',
            'SELECT id FROM notifications WHERE mention_message_id=$1',
            [reply.id],
          ),
        ).toEqual([]);
        expect(
          await asRole(role, null, 'SELECT readable_mention_notification($1) AS readable', [
            reply.id,
          ]),
        ).toEqual([{ readable: false }]);
      }
      await pool().query('UPDATE messages SET deleted_at=10 WHERE id=$1', [root.id]);
      for (const role of ['app_user', reader, inheritor]) {
        expect(
          await asRole(role, 'alice', 'SELECT * FROM message_mentions WHERE message_id=$1', [
            reply.id,
          ]),
        ).toEqual([]);
        expect(
          await asRole(
            role,
            'alice',
            'UPDATE notifications SET read=true WHERE mention_message_id=$1 RETURNING id',
            [reply.id],
          ),
        ).toEqual([]);
        expect(
          await asRole(
            role,
            'alice',
            'DELETE FROM notifications WHERE mention_message_id=$1 RETURNING id',
            [reply.id],
          ),
        ).toEqual([]);
      }
    },
  );
  it('hard-deletes occurrence and typed notification dependencies with the source thread', async () => {
    await app.postThreadReply('owner', project.slug, root.id, '@alice', 'cascade');
    await pool().query('DELETE FROM messages WHERE id=$1', [root.id]);
    expect(await counts()).toMatchObject({ messages: 0, mentions: 0, notifications: 0 });
  });
});
