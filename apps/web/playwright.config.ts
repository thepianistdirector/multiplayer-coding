import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../../tests/e2e',
  use: { baseURL: 'http://127.0.0.1:3000', trace: 'off' },
  webServer: {
    command: 'pnpm --filter @multiplayer/web dev',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
