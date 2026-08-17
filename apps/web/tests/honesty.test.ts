import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { listSourceFiles } from '../lib/nav-routes';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

test('mp_session only lives in the session helper', () => {
  const files = listSourceFiles(join(webRoot, 'app')).concat(listSourceFiles(join(webRoot, 'lib')));
  const hits = files.filter((file) => readFileSync(file, 'utf8').includes('mp_session'));
  expect(hits.map((file) => file.slice(webRoot.length + 1))).toEqual(['lib/session.ts']);
});

test('pages never read app.db or mention live store copy', () => {
  const pages = listSourceFiles(join(webRoot, 'app')).filter((file) => file.endsWith('page.tsx') || file.endsWith('layout.tsx'));
  for (const file of pages) {
    const source = readFileSync(file, 'utf8');
    expect(source.includes('app.db'), file).toBe(false);
    expect(source.includes('mp_session'), file).toBe(false);
    expect(source.toLowerCase().includes('data is live from the project store'), file).toBe(false);
    expect(source.includes('Settings persist through the real user record'), file).toBe(false);
  }
});
