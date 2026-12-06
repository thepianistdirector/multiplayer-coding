import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { createTestApp, ownerTestPool, type TestApp } from '../helpers/test-app.js';
import type { Project } from '../../src/models.js';
import { createId } from '../../src/ids.js';
describe.skipIf(process.env.TEST_PG !== '1')(
  'native thread writer and current-access boundaries',
  () => {
    let app: TestApp, project: Project, channel: string, other: string, root: string;
    const pool = () => ownerTestPool()!;
    beforeEach(async () => {
      app = await createTestApp();
      for (const id of ['owner', 'member', 'other'])
        await app.createSeedUser({
          id,
          email: id + '@threads-pg.invalid',
          username: 'threads_pg_' + id,
          displayName: id,
          password: 'threads-pg-password',
        });
      project = await app.createSeedProject('owner', {
        slug: 'threads-pg',
        name: 'Threads',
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
      root = (await app.postMessage('owner', channel, 'Root', 'root')).id;
      await app.setThreadSubscription('other', project.slug, root, true);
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
        const r = await pool().query('SELECT $2::int=ANY(pg_blocking_pids($1::int)) AS yes', [
          (waiter as PoolClient & { processID: number }).processID,
          (holder as PoolClient & { processID: number }).processID,
        ]);
        if (r.rows[0].yes) return;
        await new Promise((r) => setImmediate(r));
      }
      throw new Error('Expected actual lock blocker was not observed');
    }
    const post = (tx: PoolClient, nonce = 'native', id = createId('msg')) =>
      tx.query('SELECT * FROM post_thread_reply($1,$2,$3,$4,$5,$6)', [
        project.id,
        root,
        id,
        'Native reply',
        nonce,
        1000,
      ]);
    const subscription = (tx: PoolClient, active: boolean) =>
      tx.query('SELECT set_thread_subscription($1,$2,$3)', [project.id, root, active]);
    async function counts() {
      const r = await pool().query(
        'SELECT (SELECT count(*)::int FROM messages WHERE thread_root_id IS NOT NULL) AS replies,(SELECT count(*)::int FROM notifications WHERE reply_message_id IS NOT NULL) AS notifications',
      );
      return r.rows[0];
    }
    it('denies direct reply inserts, reparenting and scope mutations while old root inserts remain compatible', async () => {
      let tx = await start('member');
      try {
        await expect(
          tx.query(
            `INSERT INTO messages(id,project_id,channel_id,thread_root_id,author_user_id,author_type,body,nonce,created_at) VALUES('direct',$1,$2,$3,'member','HUMAN','Bypass','direct',1)`,
            [project.id, channel, root],
          ),
        ).rejects.toMatchObject({ code: '42501' });
      } finally {
        await close(tx);
      }
      const reply = await app.postThreadReply('member', project.slug, root, 'Reply', 'valid');
      for (const [sql, params] of [
        ['UPDATE messages SET thread_root_id=NULL WHERE id=$1', [reply.id]],
        ['UPDATE messages SET thread_root_id=$1 WHERE id=$2', [reply.id, root]],
        ['UPDATE messages SET channel_id=$1 WHERE id=$2', [other, reply.id]],
        ['UPDATE messages SET thread_root_id=$1 WHERE id=$1', [reply.id]],
      ] as const) {
        tx = await start('member');
        try {
          await expect(tx.query(sql, [...params])).rejects.toMatchObject({ code: '23514' });
        } finally {
          await close(tx);
        }
      }
      for (const [id, parent, scope] of [
        ['nested', reply.id, channel],
        ['self', 'self', channel],
        ['wrong-channel', root, other],
      ]) {
        tx = await start();
        try {
          await expect(
            tx.query(
              `INSERT INTO messages(id,project_id,channel_id,thread_root_id,author_user_id,author_type,body,nonce,created_at) VALUES($1,$2,$3,$4,'member','HUMAN','Invalid',$1,1)`,
              [id, project.id, scope, parent],
            ),
          ).rejects.toMatchObject({ code: '23514' });
        } finally {
          await close(tx);
        }
      }
      tx = await start('member');
      try {
        await tx.query(
          `INSERT INTO messages(id,project_id,channel_id,author_user_id,author_type,body,nonce,created_at) VALUES('legacy-root',$1,$2,'member','HUMAN','Root','legacy-root',1)`,
          [project.id, channel],
        );
        await tx.query('COMMIT');
      } finally {
        await close(tx);
      }
      expect(
        (await app.readChannelHistory(project.slug, channel, 'member')).messages.map((m) => m.id),
      ).toContain('legacy-root');
      const privileges = await pool().query(
        "SELECT has_function_privilege('app_user','insert_user_notification(text,text,text,text,bigint)','EXECUTE') AS general,has_function_privilege('app_user','lock_message_thread(text,text,boolean)','EXECUTE') AS internal,has_table_privilege('app_user','thread_subscriptions','INSERT') AS direct",
      );
      expect(privileges.rows[0]).toEqual({ general: false, internal: false, direct: false });
    });
    it('rolls back inserted reply, arrival allocation and all notifications after a fan-out failure', async () => {
      const before = (
        await pool().query(
          'SELECT last_position FROM project_message_counters WHERE project_id=$1',
          [project.id],
        )
      ).rows[0];
      await pool().query(
        `CREATE FUNCTION public.test_thread_notification_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.reply_message_id IS NOT NULL THEN RAISE EXCEPTION 'Synthetic fanout failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_thread_notification_failure BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION public.test_thread_notification_failure()`,
      );
      const tx = await start('member');
      try {
        await expect(post(tx)).rejects.toThrow('Synthetic fanout failure');
        await tx.query('ROLLBACK');
        expect(await counts()).toEqual({ replies: 0, notifications: 0 });
        expect(
          (
            await pool().query(
              'SELECT last_position FROM project_message_counters WHERE project_id=$1',
              [project.id],
            )
          ).rows[0],
        ).toEqual(before);
      } finally {
        await close(tx);
        await pool().query(
          'DROP TRIGGER test_thread_notification_failure ON notifications; DROP FUNCTION public.test_thread_notification_failure()',
        );
      }
    });
    it('returns one committed reply and one event per recipient when a nonce race waits', async () => {
      const a = await start('member'),
        b = await start('member');
      let pending: Promise<unknown> | undefined;
      try {
        const first = await post(a);
        pending = post(b).then((r) => r.rows[0]);
        await blocked(b, a);
        await a.query('COMMIT');
        expect(await pending).toEqual(first.rows[0]);
        await b.query('COMMIT');
        expect(await counts()).toEqual({ replies: 1, notifications: 1 });
      } finally {
        await close(a, b);
        await pending;
      }
    });
    it.each([
      'unsubscribe',
      'recipient-removal',
      'actor-removal',
      'actor-downgrade',
      'root-deletion',
    ] as const)('rechecks %s committed while a reply waits', async (mode) => {
      const a = await start(mode === 'unsubscribe' ? 'other' : undefined),
        b = await start('member');
      let pending: Promise<unknown> | undefined;
      try {
        if (mode === 'unsubscribe') await subscription(a, false);
        if (mode === 'recipient-removal')
          await a.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='other'", [
            project.id,
          ]);
        if (mode === 'actor-removal')
          await a.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='member'", [
            project.id,
          ]);
        if (mode === 'actor-downgrade')
          await a.query(
            "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id='member'",
            [project.id],
          );
        if (mode === 'root-deletion')
          await a.query('UPDATE messages SET deleted_at=10 WHERE id=$1', [root]);
        pending = post(b).catch((e) => e);
        await blocked(b, a);
        await a.query('COMMIT');
        const result = await pending;
        if (mode === 'actor-removal' || mode === 'actor-downgrade' || mode === 'root-deletion') {
          expect(result).toMatchObject({ code: mode === 'root-deletion' ? 'P0002' : '42501' });
          await b.query('ROLLBACK');
          expect(await counts()).toEqual({ replies: 0, notifications: 0 });
        } else {
          expect(result).toHaveProperty('rows');
          await b.query('COMMIT');
          expect(await counts()).toEqual({ replies: 1, notifications: 0 });
        }
      } finally {
        await close(a, b);
        await pending;
      }
    });
    it.each(['unsubscribe', 'recipient-removal', 'root-deletion'] as const)(
      'holds admitted reply and recipient authority through commit before later %s',
      async (mode) => {
        const a = await start('member'),
          b = await start(mode === 'unsubscribe' ? 'other' : undefined);
        let pending: Promise<unknown> | undefined;
        try {
          await post(a);
          pending =
            mode === 'unsubscribe'
              ? subscription(b, false)
              : mode === 'recipient-removal'
                ? b.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='other'", [
                    project.id,
                  ])
                : b.query('UPDATE messages SET deleted_at=10 WHERE id=$1', [root]);
          await blocked(b, a);
          await a.query('COMMIT');
          await pending;
          await b.query('COMMIT');
          expect(await counts()).toEqual({ replies: 1, notifications: 1 });
          const inbox = await app.queryInbox('other', { category: 'REPLY' });
          expect(inbox.items).toHaveLength(mode === 'unsubscribe' ? 1 : 0);
        } finally {
          await close(a, b);
          await pending;
        }
      },
    );
    it('uses current-access RLS for raw reply/reaction/inbox reads and triage, and cannot detach typed target', async () => {
      const reply = await app.postThreadReply(
        'member',
        project.slug,
        root,
        'Sensitive reply',
        'native-visible',
      );
      await app.setMessageReaction('other', project.slug, channel, reply.id, 'eyes', true);
      const notification = (await app.queryInbox('other', { category: 'REPLY' })).items[0]!;
      let tx = await start('other');
      try {
        await expect(
          tx.query('UPDATE notifications SET reply_message_id=NULL WHERE id=$1', [notification.id]),
        ).rejects.toMatchObject({ code: '23514' });
      } finally {
        await close(tx);
      }
      await pool().query('UPDATE messages SET deleted_at=10 WHERE id=$1', [root]);
      tx = await start('other');
      try {
        expect((await tx.query('SELECT body FROM messages WHERE id=$1', [reply.id])).rows).toEqual(
          [],
        );
        expect(
          (await tx.query('SELECT * FROM message_reactions WHERE message_id=$1', [reply.id])).rows,
        ).toEqual([]);
        expect(
          (
            await tx.query('SELECT * FROM message_reaction_versions WHERE message_id=$1', [
              reply.id,
            ])
          ).rows,
        ).toEqual([]);
        expect(
          (await tx.query('SELECT * FROM notifications WHERE id=$1', [notification.id])).rows,
        ).toEqual([]);
        expect(
          (
            await tx.query(
              'UPDATE notifications SET read=true,archived_at=10 WHERE id=$1 RETURNING id',
              [notification.id],
            )
          ).rows,
        ).toEqual([]);
      } finally {
        await close(tx);
      }
    });
    it('holds the live root when accepting a reaction to its reply', async () => {
      const reply = await app.postThreadReply(
        'member',
        project.slug,
        root,
        'Reply',
        'reaction-root',
      );
      const a = await start('member'),
        b = await start();
      let pending: Promise<unknown> | undefined;
      try {
        await a.query('SELECT set_message_reaction($1,$2,$3,$4,true)', [
          project.id,
          channel,
          reply.id,
          'heart',
        ]);
        pending = b.query('UPDATE messages SET deleted_at=10 WHERE id=$1', [root]);
        await blocked(b, a);
        await a.query('COMMIT');
        await pending;
        await b.query('COMMIT');
        await expect(
          app.setMessageReaction('member', project.slug, channel, reply.id, 'heart', false),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      } finally {
        await close(a, b);
        await pending;
      }
    });
    it('rechecks organization authority revoked while reply admission waits', async () => {
      const org = await app.createOrganization('owner', { name: 'Org', slug: 'thread-native-org' });
      await pool().query('UPDATE projects SET organization_id=$1 WHERE id=$2', [
        org.id,
        project.id,
      ]);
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
        pending = post(b).catch((e) => e);
        await blocked(b, a);
        await a.query('COMMIT');
        expect(await pending).toMatchObject({ code: '42501' });
        await b.query('ROLLBACK');
        expect(await counts()).toEqual({ replies: 0, notifications: 0 });
      } finally {
        await close(a, b);
        await pending;
      }
    });
    it('native acknowledgement rejects reply targets without moving the root watermark', async () => {
      const reply = await app.postThreadReply('member', project.slug, root, 'Reply', 'ack-reply');
      const tx = await start('other');
      try {
        await expect(
          tx.query('SELECT advance_channel_read($1,$2,$3)', [project.id, channel, reply.id]),
        ).rejects.toMatchObject({ code: 'P0002' });
        await tx.query('ROLLBACK');
        expect(
          (
            await pool().query(
              "SELECT * FROM channel_read_states WHERE project_id=$1 AND user_id='other'",
              [project.id],
            )
          ).rows,
        ).toEqual([]);
      } finally {
        await close(tx);
      }
    });
    it.each(['root', 'reply'] as const)(
      'hard deleting %s cascades typed notification and reactions without losing classification',
      async (target) => {
        const reply = await app.postThreadReply(
          'member',
          project.slug,
          root,
          'Reply',
          'delete-root',
        );
        await app.setMessageReaction('other', project.slug, channel, reply.id, 'heart', true);
        const before = (
          await pool().query(
            'SELECT last_position FROM project_message_counters WHERE project_id=$1',
            [project.id],
          )
        ).rows[0];
        const notification = (await app.queryInbox('other', { category: 'REPLY' })).items[0]!;
        await pool().query('DELETE FROM messages WHERE id=$1', [
          target === 'root' ? root : reply.id,
        ]);
        expect((await app.inbox('other')).map((n) => n.id)).not.toContain(notification.id);
        expect((await app.queryInbox('other', { category: 'REPLY' })).items).toEqual([]);
        await expect(
          app.markNotificationRead('other', notification.id, true),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect(await app.archiveNotifications('other', [notification.id])).toEqual([]);
        expect(await counts()).toEqual({ replies: 0, notifications: 0 });
        expect((await pool().query('SELECT * FROM thread_subscriptions')).rows).toHaveLength(
          target === 'root' ? 0 : 1,
        );
        expect((await pool().query('SELECT * FROM message_reactions')).rows).toEqual([]);
        expect(
          (
            await pool().query(
              'SELECT last_position FROM project_message_counters WHERE project_id=$1',
              [project.id],
            )
          ).rows[0],
        ).toEqual(before);
      },
    );
  },
);
