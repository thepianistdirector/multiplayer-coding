import { defineConfig } from 'vitest/config';

const pg = process.env.TEST_PG === '1';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    fileParallelism: !pg,
    // The Postgres budget is a ceiling, not a hang detector. At 15s it was catching load
    // rather than defects: the slowest acceptance scenarios cost ~5s each against an idle
    // container, and reviewers running full suites against the one shared container pushed
    // them past it — a red suite that passed on rerun and told us nothing either way.
    //
    // The two waits this suite actually produces are bounded well under the new ceiling:
    // lock_timeout (3s) for a blocked statement and connectionTimeoutMillis (10s) for a
    // pool checkout, both failing with a named error. Neither bounds slow non-locking SQL
    // or a promise that never settles — a reviewer was right to say the earlier version of
    // this comment claimed they did. Those still surface here, just later.
    testTimeout: pg ? 45_000 : 5_000,
    // Same reasoning for the per-file setup, which migrates a scratch database.
    hookTimeout: pg ? 60_000 : 10_000,
  },
});
