import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { canEnumerateInSearch } from '@multiplayer/domain';
import type { Project } from '../../src/models.js';
import {
  loadPublicProfiles,
  loadVisibleProjectBySlug,
  mapProject,
  mapProjectMember,
  projectAccessFor,
  viewerPg,
} from '../../src/pg/authz.js';
import { withActor, type PgContext, type Pool } from '../../src/pg/client.js';
import { loadProjectWorkspace } from '../../src/pg/identity.js';
import { insertUser, openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

/** Prior workspace read, retained as a native/domain oracle for exact output and query comparisons. */
async function originalWorkspace(ctx: PgContext, slug: string, actor: string | null) {
  return withActor(ctx.pool, actor, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actor);
    const channels = await tx.query<{ id: string; name: string }>(
      'SELECT id, name FROM channels WHERE project_id = $1 ORDER BY name ASC, id ASC',
      [project.id],
    );
    const rows = await tx.query('SELECT * FROM project_members WHERE project_id = $1', [
      project.id,
    ]);
    const members = rows.rows.map((row) => mapProjectMember(row));
    const names = await loadPublicProfiles(
      tx,
      members.map((member) => member.userId),
    );
    const viewer = await viewerPg(tx, actor);
    const projects = await tx.query('SELECT * FROM projects ORDER BY created_at ASC, id ASC');
    const rail: Project[] = [];
    for (const row of projects.rows) {
      const item = mapProject(row);
      if (canEnumerateInSearch(await projectAccessFor(tx, item), viewer)) rail.push(item);
      if (rail.length >= 8) break;
    }
    return {
      project,
      channels: channels.rows,
      members: members.map((member) => ({
        userId: member.userId,
        role: member.role,
        sponsored: member.sponsored,
        displayName: names.get(member.userId) ?? member.userId,
      })),
      rail,
    };
  });
}

interface QueryObservation {
  sql: string;
  rows: number;
  bytes: number;
}
function measuredContext(h: PgHarness) {
  const queries: QueryObservation[] = [];
  const pool = {
    async connect() {
      const client = await h.app.pool.connect();
      return new Proxy(client, {
        get(target, key) {
          if (key === 'query')
            return async (sql: string, values?: unknown[]) => {
              const result = await target.query(sql, values);
              queries.push({
                sql,
                rows: result.rows.length,
                bytes: Buffer.byteLength(JSON.stringify(result.rows)),
              });
              return result;
            };
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  } as Pool;
  return { ctx: { pool, servicePool: h.app.servicePool, adapters: h.app.adapters }, queries };
}

const projectId = (i: number) => `rail_${String(i).padStart(4, '0')}`;
async function seedProjects(h: PgHarness, count: number) {
  await h.owner.query(
    `INSERT INTO projects(id, owner_user_id, slug, name, tagline, description_markdown,
      visibility, kind, status, category, created_at)
     SELECT 'rail_' || lpad(i::text,4,'0'), 'rail_owner', 'rail-' || i, 'Project ' || i,
       'Tagline ' || i, 'Description ' || i, 'PUBLIC', 'OPEN_SOURCE', 'ACTIVE', 'tools', i / 2
     FROM generate_series(0,$1::int - 1) AS i`,
    [count],
  );
  await h.owner.query(
    `INSERT INTO project_members(project_id,user_id,role,sponsored,created_at)
     SELECT id,'rail_owner','OWNER',false,0 FROM projects`,
  );
  await h.owner.query(
    `INSERT INTO channels(id,project_id,name,kind) VALUES
      ('rail_chan_b',$1,'Beta','PROJECT_GENERAL'),('rail_chan_a',$1,'Alpha','PROJECT_GENERAL')`,
    [projectId(count - 1)],
  );
}

describe.skipIf(!PG_ENABLED)('bounded workspace rail', () => {
  let h: PgHarness;
  beforeAll(async () => {
    h = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(h);
    for (const id of ['owner', 'member', 'observer', 'invitee', 'org', 'outsider', 'admin']) {
      await insertUser(h.owner, {
        id: `rail_${id}`,
        username: `rail_${id}`,
        email: `${id}@rail.local.test`,
        isPlatformAdmin: id === 'admin',
      });
    }
  });
  afterAll(async () => {
    await h?.close();
  });

  it.each([8, 80, 800])(
    'keeps exact first eight and constant query/row work at %i visible projects',
    async (count) => {
      await seedProjects(h, count);
      for (const actor of [null, 'rail_outsider']) {
        const before = measuredContext(h),
          after = measuredContext(h);
        const expected = await originalWorkspace(before.ctx, `rail-${count - 1}`, actor);
        const actual = await loadProjectWorkspace(after.ctx, `rail-${count - 1}`, actor);
        expect(actual).toEqual(expected);
        expect(actual.rail.map((p) => p.id)).toEqual(
          Array.from({ length: 8 }, (_, i) => projectId(i)),
        );
        expect(after.queries).toHaveLength(actor ? 13 : 10);
        const oldRows = before.queries.find(
          (q) => q.sql === 'SELECT * FROM projects ORDER BY created_at ASC, id ASC',
        )!;
        const newRows = after.queries.find((q) => q.sql.startsWith('SELECT p.* FROM projects p'))!;
        expect(oldRows.rows).toBe(count);
        expect(newRows.rows).toBe(8);
        expect(before.queries.length - after.queries.length).toBe(actor ? 24 : 16);
        console.info(
          JSON.stringify({
            kind: 'workspace-rail-cost',
            count,
            actor: actor ?? 'anonymous',
            beforeQueries: before.queries.length,
            afterQueries: after.queries.length,
            beforeRows: oldRows.rows,
            afterRows: newRows.rows,
            beforeResultBytes: oldRows.bytes,
            afterResultBytes: newRows.bytes,
          }),
        );
      }
    },
  );

  it('returns short and empty rails without inventing entries', async () => {
    await seedProjects(h, 3);
    const ctx = measuredContext(h).ctx;
    const short = await loadProjectWorkspace(ctx, 'rail-2', null);
    expect(short).toEqual(await originalWorkspace(ctx, 'rail-2', null));
    expect(short.rail).toHaveLength(3);
    await h.owner.query("UPDATE projects SET status='DRAFT'");
    const empty = await loadProjectWorkspace(ctx, 'rail-2', 'rail_owner');
    expect(empty).toEqual(await originalWorkspace(ctx, 'rail-2', 'rail_owner'));
    expect(empty.rail).toEqual([]);
  });

  async function roleFixture() {
    await seedProjects(h, 20);
    await h.owner.query(
      `INSERT INTO organizations(id,slug,name,billing_account_id,created_at) VALUES('rail_org','rail-org','Organization','rail_bill',0)`,
    );
    await h.owner.query(
      `INSERT INTO org_members(organization_id,user_id,role) VALUES('rail_org','rail_org','ORG_MEMBER')`,
    );
    await h.owner.query(`UPDATE projects SET visibility='PRIVATE' WHERE id = ANY($1::text[])`, [
      [1, 3, 6, 8, 9, 10, 11].map(projectId),
    ]);
    await h.owner.query(`UPDATE projects SET visibility='UNLISTED' WHERE id = ANY($1::text[])`, [
      [2, 4].map(projectId),
    ]);
    await h.owner.query(`UPDATE projects SET status='DRAFT' WHERE id = ANY($1::text[])`, [
      [0, 1, 2].map(projectId),
    ]);
    await h.owner.query(`UPDATE projects SET status='ARCHIVED' WHERE id = ANY($1::text[])`, [
      [6, 7].map(projectId),
    ]);
    await h.owner.query(`UPDATE projects SET organization_id='rail_org' WHERE id=$1`, [
      projectId(3),
    ]);
    for (const [actor, role, ids] of [
      ['rail_member', 'MEMBER', [1, 4, 6]],
      ['rail_observer', 'OBSERVER', [1, 2]],
    ] as const) {
      await h.owner.query(
        `INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) SELECT id,$2,$3,false,0 FROM projects WHERE id=ANY($1::text[])`,
        [ids.map(projectId), actor, role],
      );
    }
    const now = Date.now();
    for (const i of [8, 9, 10, 11]) {
      await h.owner.query(
        `INSERT INTO invites(id,project_id,email,role,token,created_at,expires_at,accepted_at,revoked_at) VALUES($1,$2,'InViTeE@rail.local.test','MEMBER',$1,$3,$4,$5,$6)`,
        [
          `rail_invite_${i}`,
          projectId(i),
          now - 2000,
          i === 10 ? now - 1000 : now + 60000,
          i === 9 ? now - 1000 : null,
          i === 11 ? now - 1000 : null,
        ],
      );
    }
  }

  it.each([null, 'owner', 'member', 'observer', 'invitee', 'org', 'outsider', 'admin'])(
    'preserves domain enumeration and native RLS for %s',
    async (role) => {
      await roleFixture();
      const actor = role === null ? null : `rail_${role}`;
      const ctx = measuredContext(h).ctx;
      const actual = await loadProjectWorkspace(ctx, 'rail-19', actor);
      expect(actual).toEqual(await originalWorkspace(ctx, 'rail-19', actor));
      const ids = actual.rail.map((p) => p.id);
      expect(ids).not.toContain(projectId(0)); // Public DRAFT excluded even for owner/admin.
      if (role === 'org') expect(ids).not.toContain(projectId(3)); // RLS permits it, domain does not.
      if (role === 'invitee') {
        expect(ids).toContain(projectId(8));
        for (const i of [9, 10, 11]) expect(ids).not.toContain(projectId(i));
      }
      if (role === 'member') expect(ids).toContain(projectId(1));
      if (role === 'observer') expect(ids).toContain(projectId(2));
    },
  );

  it('filters public drafts before LIMIT even when an admin can read more than eight of them', async () => {
    await seedProjects(h, 20);
    await h.owner.query(`UPDATE projects SET status='DRAFT' WHERE created_at < 6`);
    const ctx = measuredContext(h).ctx;
    const result = await loadProjectWorkspace(ctx, 'rail-19', 'rail_admin');
    expect(result).toEqual(await originalWorkspace(ctx, 'rail-19', 'rail_admin'));
    expect(result.rail.map((p) => p.id)).toEqual(
      Array.from({ length: 8 }, (_, i) => projectId(i + 12)),
    );
  });

  it('rechecks membership, invitation and target visibility on the next request', async () => {
    await roleFixture();
    expect(
      (await h.app.loadProjectWorkspace('rail-19', 'rail_member')).rail.map((p) => p.id),
    ).toContain(projectId(1));
    expect(
      (await h.app.loadProjectWorkspace('rail-19', 'rail_invitee')).rail.map((p) => p.id),
    ).toContain(projectId(8));
    await h.owner.query(
      `DELETE FROM project_members WHERE project_id=$1 AND user_id='rail_member'`,
      [projectId(1)],
    );
    await h.owner.query(`UPDATE invites SET revoked_at=$1 WHERE id='rail_invite_8'`, [Date.now()]);
    for (const actor of ['rail_member', 'rail_invitee']) {
      const ctx = measuredContext(h).ctx;
      const result = await loadProjectWorkspace(ctx, 'rail-19', actor);
      expect(result).toEqual(await originalWorkspace(ctx, 'rail-19', actor));
      expect(result.rail.map((p) => p.id)).not.toContain(
        projectId(actor === 'rail_member' ? 1 : 8),
      );
    }
    for (const [slug, actor] of [
      ['rail-1', 'rail_member'],
      ['rail-8', 'rail_invitee'],
      ['not-present', 'rail_outsider'],
    ] as const) {
      const observed = measuredContext(h);
      await expect(loadProjectWorkspace(observed.ctx, slug, actor)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(
        observed.queries.some(
          (q) => q.sql.includes('FROM channels') || q.sql.startsWith('SELECT p.*'),
        ),
      ).toBe(false);
    }
  });
});
