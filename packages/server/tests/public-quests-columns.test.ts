import { describe, expect, it } from 'vitest';
import type { PgContext } from '../src/pg/client.js';
import { listProjectTaskPage, searchPublicQuests } from '../src/pg/task-list-page.js';

// The public quest board reads a page of open tasks on every /quests render. Selecting whole task
// rows sent each quest's body, fence and planning evidence from
// Postgres on every view (the likely cause of the 2026-12-09 network-transfer quota outage).
// The read must ask only for what a quest ticket shows; the Postgres suite proves the summaries
// stay identical (task-list-page.test.ts).
describe('public quest board read', () => {
  it('selects only the task columns the board shows', async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string) => {
        statements.push(sql);
        return { rows: /count\(\*\) AS total/.test(sql) ? [{ total: '0' }] : [] };
      },
      release: () => undefined,
    };
    const ctx = { pool: { connect: async () => client } } as unknown as PgContext;

    await expect(searchPublicQuests(ctx, { q: '', available: false, limit: 48, offset: 0 })).resolves.toEqual({ total: 0, quests: [] });

    // The count now travels with the tickets. Still inspect the query that returns their fields.
    const reads = statements.filter((sql) => /FROM tasks t JOIN projects p/.test(sql));
    expect(reads).toHaveLength(1);
    const read = reads[0]!;
    expect(read).toMatch(/count\(\*\) AS total/);
    expect(read).toMatch(/t\.fields->>'goal' AS quest_goal/);
    expect(read).not.toMatch(/\bt\.\*/);
    expect(read).not.toMatch(/planning_source_evidence/);
    // Task fields are read by key, never as the whole JSON document that carries the body.
    expect(read).not.toMatch(/\bt\.fields\b(?!\s*->)/);
    expect(read).not.toMatch(/'body'/);
  });

  it('reads only summary columns for a project task page too', async () => {
    const statements: string[] = [];
    const project = {
      id: 'prj_1', organization_id: null, owner_user_id: 'usr_1', slug: 'demo', name: 'Demo', tagline: 't',
      description_markdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', status: 'ACTIVE', license_spdx: null,
      cover_object_key: null, category: 'tools', created_at: '1', archived_at: null, beta_free: true,
    };
    const client = {
      query: async (sql: string) => {
        statements.push(sql);
        if (/lookup_project_by_slug/.test(sql)) return { rows: [project] };
        if (/count\(\*\) AS all/.test(sql)) {
          return { rows: [{ all: 0, open: 0, closed: 0, ready: 0, available: 0, underway: 0, backlog: 0, unpublished: 0, filtered_all: 0, filtered_open: 0, filtered_closed: 0, before_anchor: 0, after_anchor: 0 }] };
        }
        return { rows: [] };
      },
      release: () => undefined,
    };
    const ctx = { pool: { connect: async () => client } } as unknown as PgContext;

    await expect(listProjectTaskPage(ctx, 'demo', null)).resolves.toMatchObject({ tasks: [] });

    const read = statements.find((sql) => /ORDER BY t\.created_at/.test(sql));
    expect(read).toBeDefined();
    expect(read).not.toMatch(/\bt\.\*/);
    expect(read).not.toMatch(/planning_source_evidence/);
    expect(read).not.toMatch(/\bt\.fields\b(?!\s*->)/);
    expect(read).toMatch(/\bt\.created_at\b/);
  });
});
