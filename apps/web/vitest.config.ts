import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // A worker's first test may wait while the others migrate their databases.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
