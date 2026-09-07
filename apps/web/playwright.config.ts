import { defineConfig } from '@playwright/test';

// Use a seeded production build. This verifies deployed rendering and the production CSP.
// PLAYWRIGHT_BASE_URL selects an already-running isolated test server.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000';
export default defineConfig({
  testDir: './e2e',
  use: { baseURL, trace: 'off' },
  ...(process.env.PLAYWRIGHT_BASE_URL ? {} : {
    webServer: {
      command: 'pnpm --filter @multiplayer/web start',
      url: baseURL,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  }),
});
