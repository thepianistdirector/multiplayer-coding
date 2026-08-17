import { defineConfig } from 'vitest/config';

const pg = process.env.TEST_PG === '1';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    fileParallelism: !pg,
    testTimeout: pg ? 15_000 : 5_000,
  },
});
