import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openPgHarness, PG_ENABLED, type PgHarness } from './harness.js';

// Chat, follows, quest questions, needs, releases, runners, jam entries, join links and spend logs (#203).
const TABLES = [
  'channel_read_states', 'channels', 'credit_ledger', 'follows', 'jam_scores', 'jam_submissions', 'jam_tracks',
  'message_mentions', 'message_reaction_versions', 'message_reactions', 'messages', 'project_join_links',
  'project_message_counters', 'project_needs', 'proposal_revisions', 'provider_spend', 'pulls', 'releases',
  'run_events', 'runners', 'task_question_decisions', 'task_questions', 'task_revisions', 'thread_subscriptions',
];
const COLUMNS = ['message_join_position', 'mention_message_id', 'reply_message_id'];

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
