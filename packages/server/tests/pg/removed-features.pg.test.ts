import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate, migrationsDir } from '@multiplayer/db';
import { ensureTestDatabase, requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, openPgHarness, PG_ENABLED, type PgHarness } from './harness.js';

// Chat, follows, quest questions, needs, releases, runners, jam entries, join links and spend logs (#203).
const TABLES = [
  'channel_read_states', 'channels', 'credit_ledger', 'follows', 'jam_scores', 'jam_submissions', 'jam_tracks',
  'message_mentions', 'message_reaction_versions', 'message_reactions', 'messages', 'project_join_links',
  'project_message_counters', 'project_needs', 'proposal_revisions', 'provider_spend', 'pulls', 'releases',
  'run_events', 'runners', 'task_question_decisions', 'task_questions', 'task_revisions', 'thread_subscriptions',
];
const COLUMNS = ['message_join_position', 'mention_message_id', 'reply_message_id'];
// Served chat, needs and quest questions without naming a table.
const FUNCTIONS = [
  'can_configure_project_needs', 'message_mention_candidates', 'normalize_project_need_content',
  'task_question_authority', 'thread_url_component',
];

let h: PgHarness;

describe.skipIf(!PG_ENABLED)('tables of removed features', () => {
  beforeAll(async () => {
    h = await openPgHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('are gone, along with the columns that pointed at them', async () => {
    const tables = await h.owner.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1)",
      [TABLES],
    );
    expect(tables.rows).toEqual([]);
    const columns = await h.owner.query(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = ANY($1)",
      [COLUMNS],
    );
    expect(columns.rows).toEqual([]);
  });

  // Postgres does not track what a function body reads: a leftover would only fail when someone calls it.
  it('leave none of their helper functions behind', async () => {
    const left = await h.owner.query('SELECT proname FROM pg_proc WHERE proname = ANY($1)', [FUNCTIONS]);
    expect(left.rows).toEqual([]);
  });

  it('are not named by any function that remains', async () => {
    const names = TABLES.join('|');
    const { rows } = await h.owner.query(
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND (p.prosrc ~* $1 OR p.prosrc ~* $2) ORDER BY 1`,
      [
        `\\m(from|join|into|update)\\s+(only\\s+)?(public\\.)?(${names})\\M|\\mpublic\\.(${names})\\M`,
        `\\m(${COLUMNS.join('|')})\\M`,
      ],
    );
    expect(rows).toEqual([]);
  });
});

describe.skipIf(!PG_ENABLED)('dropping chat from a database that used it', () => {
  it('deletes the notices that pointed at chat, which nothing hides from a former member any more', async () => {
    const target = new URL(requiredDatabaseUrl());
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(target.hostname);
    target.pathname = `/tanduna_chat_upgrade_${process.pid}`;
    const owner = createPool(await ensureTestDatabase(target.toString()));
    try {
      await owner.query(
        'CREATE TABLE _migrations(id text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())',
      );
      for (const file of (await readdir(migrationsDir()))
        .filter((name) => name.endsWith('.sql') && name < '0084')
        .sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES($1)', [file]);
      }
      await insertUser(owner, { id: 'usr_former', username: 'former', email: 'former@local.test' });
      const client = await owner.connect();
      try {
        // The chat messages themselves do not matter here, so skip their foreign keys and triggers.
        await client.query('SET session_replication_role = replica');
        await client.query(
          `INSERT INTO notifications (id, user_id, title, body, category, reply_message_id, mention_message_id, created_at)
           VALUES ('ntf_reply', 'usr_former', 't', 'b', 'REPLY', 'msg_1', NULL, 1),
                  ('ntf_mention', 'usr_former', 't', 'b', 'MENTION', NULL, 'msg_2', 2),
                  ('ntf_plain', 'usr_former', 't', 'b', NULL, NULL, NULL, 3)`,
        );
        await client.query('SET session_replication_role = DEFAULT');
      } finally {
        client.release();
      }

      await migrate(owner);

      const kept = await owner.query<{ id: string }>('SELECT id FROM notifications ORDER BY id');
      expect(kept.rows.map((row) => row.id)).toEqual(['ntf_plain']);
    } finally {
      await owner.end();
    }
  });
});
