import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openPgHarness, resetHarness, type PgHarness } from './harness.js';

describe.skipIf(process.env.TEST_PG !== '1')('thread restrictions across reader roles', () => {
  // This role is intentionally outside app_user membership and cannot bypass RLS.
  const reader = `thread_reader_${randomUUID().replaceAll('-', '')}`;
  const roles = ['app_user', reader];
  let harness: PgHarness;
  let createdRole = false;
  let projectId: string, channelId: string, rootId: string, replyId: string;
  let sharedRoles: unknown[];
  const sharedRoleState = async () =>
    (
      await harness.owner.query(
        "SELECT rolname,rolconfig,rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname IN ('app_user','app_service') ORDER BY rolname",
      )
    ).rows;

  beforeAll(async () => {
    harness = await openPgHarness();
    sharedRoles = await sharedRoleState();
    await harness.owner.query(
      `CREATE ROLE "${reader}" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
    );
    createdRole = true;
    await harness.owner.query(`GRANT USAGE ON SCHEMA public TO "${reader}"`);
    // Bounded grants needed by the existing public message/inbox policy call chain,
    // including projects_select and the invite policies it reaches. No hosted ACL dump.
    await harness.owner.query(
      `GRANT SELECT ON public.messages,public.projects,public.users,public.invites,public.org_members,public.project_members,public.notifications TO "${reader}"`,
    );
    await harness.owner.query(
      `GRANT EXECUTE ON FUNCTION public.current_app_user(),public.can_view_project(text),public.can_read_project_content(text),public.is_project_member(text),public.is_org_member(text),public.is_platform_admin(),public.invite_is_live(bigint,bigint,bigint,bigint,text),public.has_matching_project_invite(text,text) TO "${reader}"`,
    );
    // Explicitly granted only to exercise hidden-row triage under RLS.
    await harness.owner.query(`GRANT UPDATE,DELETE ON public.notifications TO "${reader}"`);
  });

  afterAll(async () => {
    if (!harness) return;
    try {
      if (createdRole) {
        await harness.owner.query(`DROP OWNED BY "${reader}"`);
        await harness.owner.query(`DROP ROLE "${reader}"`);
      }
      expect(await sharedRoleState()).toEqual(sharedRoles);
    } finally {
      await harness.close();
    }
  });

  beforeEach(async () => {
    await resetHarness(harness);
    const app = harness.app;
    for (const id of ['owner', 'member', 'outsider']) {
      await app.createSeedUser({
        id,
        email: `${id}@thread-reader.invalid`,
        username: `thread_reader_${id}`,
        displayName: id,
        password: 'thread-reader-test-password',
      });
    }
    const project = await app.createSeedProject('owner', {
      slug: 'thread-reader',
      name: 'Thread reader',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    projectId = project.id;
    await app.joinCommunity('member', project.id);
    channelId = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!.id;
    rootId = (await app.postMessage('owner', channelId, 'Root', 'root')).id;
    await app.setThreadSubscription('member', project.slug, rootId, true);
    replyId = (await app.postThreadReply('owner', project.slug, rootId, 'Reply', 'reply')).id;
    await harness.owner.query(
      "INSERT INTO notifications(id,user_id,title,body,read,created_at) VALUES('ordinary','member','Ordinary','Legacy notification',false,1)",
    );
  });

  async function asRole(role: string, actor: string | null, sql: string, params: string[] = []) {
    const tx = await harness.owner.connect();
    try {
      await tx.query('BEGIN');
      await tx.query(`SET LOCAL ROLE "${role}"`);
      // Synthetic trusted actor injection, not a browser/JWT impersonation claim.
      // Empty context separately exercises the anonymous inbox boundary.
      await tx.query("SELECT set_config('app.user_id',$1,true)", [actor ?? '']);
      return (await tx.query(sql, params)).rows;
    } finally {
      await tx.query('ROLLBACK');
      tx.release();
    }
  }

  const messages = (role: string, actor: string | null = null) =>
    asRole(role, actor, 'SELECT id FROM messages WHERE deleted_at IS NULL ORDER BY id');
  const inbox = (role: string, actor: string | null = 'member') =>
    asRole(role, actor, 'SELECT id,reply_message_id FROM notifications ORDER BY id');
  const liveMessages = () => [rootId, replyId].sort().map((id) => ({ id }));
  const ordinaryInbox = [{ id: 'ordinary', reply_message_id: null }];

  it('preserves live public roots, replies and eligible inbox rows for both reader roles', async () => {
    for (const role of roles) {
      expect(await messages(role)).toEqual(liveMessages());
      expect(await inbox(role)).toEqual(
        expect.arrayContaining([
          ...ordinaryInbox,
          { id: expect.any(String), reply_message_id: replyId },
        ]),
      );
      expect(await inbox(role)).toHaveLength(2);
      expect(await inbox(role, null)).toEqual([]);
    }
  });

  it('hides a live reply and its typed inbox row after root deletion for both roles', async () => {
    await harness.owner.query('UPDATE messages SET deleted_at=100 WHERE id=$1', [rootId]);
    for (const role of roles) {
      expect(await messages(role)).toEqual([]);
      expect(await inbox(role)).toEqual(ordinaryInbox);
      expect(await inbox(role, null)).toEqual([]);
    }
  });

  it('preserves private member reads while hiding private threads from anonymous and outsider readers', async () => {
    await harness.owner.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [projectId]);
    for (const role of roles) {
      expect(await messages(role)).toEqual([]);
      expect(await messages(role, 'outsider')).toEqual([]);
      expect(await messages(role, 'member')).toEqual(liveMessages());
      expect(await inbox(role)).toHaveLength(2);
      expect(await inbox(role, 'outsider')).toEqual([]);
      for (const actor of [null, 'outsider', 'member']) {
        expect(
          await asRole(role, actor, 'SELECT live_thread_root($1,$2,$3) AS root', [
            rootId,
            projectId,
            channelId,
          ]),
        ).toEqual([{ root: actor === 'member' }]);
        expect(
          await asRole(role, actor, 'SELECT readable_reply_notification($1) AS reply', [replyId]),
        ).toEqual([{ reply: actor === 'member' }]);
      }
    }
  });

  it('hides typed inbox rows after public-project membership loss and keeps ordinary notifications', async () => {
    await harness.owner.query(
      "DELETE FROM project_members WHERE project_id=$1 AND user_id='member'",
      [projectId],
    );
    for (const role of roles) {
      expect(await messages(role, 'member')).toEqual(liveMessages());
      expect(await inbox(role)).toEqual(ordinaryInbox);
    }
  });

  it('hides deleted-reply notifications while retaining the live root', async () => {
    await harness.owner.query('UPDATE messages SET deleted_at=100 WHERE id=$1', [replyId]);
    for (const role of roles) {
      expect(await messages(role)).toEqual([{ id: rootId }]);
      expect(await inbox(role)).toEqual(ordinaryInbox);
    }
  });

  it('updates and deletes zero hidden typed inbox rows even with explicit triage grants', async () => {
    await harness.owner.query('UPDATE messages SET deleted_at=100 WHERE id=$1', [rootId]);
    for (const role of roles) {
      expect(
        await asRole(
          role,
          'member',
          'UPDATE notifications SET read=true WHERE reply_message_id=$1 RETURNING id',
          [replyId],
        ),
      ).toEqual([]);
      expect(
        await asRole(
          role,
          'member',
          'DELETE FROM notifications WHERE reply_message_id=$1 RETURNING id',
          [replyId],
        ),
      ).toEqual([]);
    }
  });

  it('grants only boolean reader helpers, preserving closed thread mutation and subscription access', async () => {
    expect(
      (
        await harness.owner.query(
          'SELECT rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname=$1',
          [reader],
        )
      ).rows,
    ).toEqual([{ rolsuper: false, rolbypassrls: false, rolcanlogin: false }]);
    expect(
      (
        await harness.owner.query(
          "SELECT pg_has_role($1,'app_user','MEMBER') AS app_member,has_function_privilege($1,'live_thread_root(text,text,text)','EXECUTE') AS root_reader,has_function_privilege($1,'readable_reply_notification(text)','EXECUTE') AS reply_reader,has_function_privilege($1,'post_thread_reply(text,text,text,text,text,bigint)','EXECUTE') AS post_reply,has_function_privilege($1,'set_thread_subscription(text,text,boolean)','EXECUTE') AS subscribe,has_table_privilege($1,'thread_subscriptions','SELECT') AS subscriptions",
          [reader],
        )
      ).rows,
    ).toEqual([
      {
        app_member: false,
        root_reader: true,
        reply_reader: true,
        post_reply: false,
        subscribe: false,
        subscriptions: false,
      },
    ]);
    for (const sql of [
      "SELECT post_thread_reply('project','root','reply','body','nonce',1)",
      "SELECT set_thread_subscription('project','root',true)",
      'SELECT * FROM thread_subscriptions',
    ]) {
      await expect(asRole(reader, 'member', sql)).rejects.toMatchObject({ code: '42501' });
    }
  });
});
