import { describe, expect, it } from 'vitest';
import type { PgContext } from '../src/pg/client.js';
import { listPublicQuests } from '../src/pg/task-list-page.js';

// The public quest board reads up to PUBLIC_QUEST_LIMIT open tasks on every /quests and landing
// render. Selecting whole task rows sent each quest's body, fence and planning evidence from
// Postgres on every view (on 2026-12-08 that read exhausted the database's network-transfer quota).
// The read must ask only for what a quest ticket shows; the Postgres suite proves the summaries
// stay identical (task-list-page.test.ts).
describe('public quest board read', () => {
  it('selects only the task columns the board shows', async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string) => {
        statements.push(sql);
        return { rows: [] };
      },
      release: () => undefined,
    };
    const ctx = { pool: { connect: async () => client } } as unknown as PgContext;

    await expect(listPublicQuests(ctx)).resolves.toEqual([]);

    const read = statements.find((sql) => /FROM tasks t JOIN projects p/.test(sql));
    expect(read).toBeDefined();
    expect(read).not.toMatch(/\bt\.\*/);
    expect(read).not.toMatch(/planning_source_evidence/);
    // Task fields are read by key, never as the whole JSON document that carries the body.
    expect(read).not.toMatch(/\bt\.fields\b(?!\s*->)/);
    expect(read).not.toMatch(/'body'/);
  });
});
