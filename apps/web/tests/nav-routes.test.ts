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
    '/projects',
    '/app',
    '/auth/sign-in',
    '/projects/[projectSlug]/quests',
    '/projects/[projectSlug]',
    '/projects/[projectSlug]/settings',
  ]) {
    expect(routes).toContain(required);
  }
  expect(routes.some((route) => route.startsWith('/admin'))).toBe(false);
  expect(routes.some((route) => route.startsWith('/manage'))).toBe(false);
  expect(routes).not.toContain('/search');
  expect(routes).not.toContain('/explore');
  expect(routes).not.toContain('/onboarding');
  expect(routes.filter((route) => /\/(runners|runs|pulls|builds|releases|treasury|jams|pricing|needs|organizations|o|channels|threads|proposals)(\/|$)/.test(route))).toEqual([]);
});
