import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // Every file shares one database and empties it, so files run one at a time.
    fileParallelism: false,
    // A ceiling, not a hang detector. At 15s it was catching load rather than defects: the
    // slowest acceptance scenarios cost ~5s each against an idle container. A blocked
    // statement fails sooner with a named error (lock_timeout 3s, pool checkout 10s).
    testTimeout: 45_000,
    // The first file also migrates the database.
    hookTimeout: 60_000,
  },
});
