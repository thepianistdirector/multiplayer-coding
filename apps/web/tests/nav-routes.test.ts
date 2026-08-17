import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { collectAppRoutes, listSourceFiles, scanSourceFiles } from '../lib/nav-routes';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

test('no Link or href points at a missing app route', () => {
  const files = listSourceFiles(webRoot).filter((file) => !file.includes('/tests/'));
  const dead = scanSourceFiles(webRoot, files);
  expect(dead).toEqual([]);
});

test('filesystem still exposes the handmade product slices', () => {
  const routes = collectAppRoutes(join(webRoot, 'app'));
  for (const required of [
    '/',
    '/explore',
    '/app',
    '/auth/sign-in',
    '/jams',
    '/jams/[jamSlug]',
    '/p/[projectSlug]',
    '/p/[projectSlug]/tasks',
    '/p/[projectSlug]/channels/[channelId]',
    '/p/[projectSlug]/runs/[runId]',
    '/p/[projectSlug]/proposals',
    '/p/[projectSlug]/builds',
    '/p/[projectSlug]/pulls',
    '/projects/[projectSlug]',
    '/o/[orgSlug]',
  ]) {
    expect(routes).toContain(required);
  }
  expect(routes.some((route) => route.startsWith('/admin'))).toBe(false);
  expect(routes.some((route) => route.startsWith('/manage'))).toBe(false);
  expect(routes).not.toContain('/search');
  expect(routes).not.toContain('/pricing');
  expect(routes).not.toContain('/onboarding');
});
