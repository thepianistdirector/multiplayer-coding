import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { resolve } from './typescript-loader.mjs';

const repositoryParent = new URL('./seed.mjs', import.meta.url).href;

function resolutionError(code = 'ERR_MODULE_NOT_FOUND', message = 'not found') {
  return Object.assign(new Error(message), { code });
}

test('keeps an existing relative JavaScript module', async () => {
  const calls = [];
  const expected = { url: new URL('./existing.js', import.meta.url).href, format: 'module' };
  const result = await resolve('./existing.js', { parentURL: repositoryParent }, async (specifier) => {
    calls.push(specifier);
    return expected;
  });

  assert.strictEqual(result, expected);
  assert.deepEqual(calls, ['./existing.js']);
});

test('retries only a missing repository-relative JavaScript module as TypeScript', async () => {
  const calls = [];
  const expected = { url: new URL('./missing.ts', import.meta.url).href, format: 'module' };
  const result = await resolve('./missing.js', { parentURL: repositoryParent }, async (specifier) => {
    calls.push(specifier);
    if (calls.length === 1) throw resolutionError();
    return expected;
  });

  assert.strictEqual(result, expected);
  assert.deepEqual(calls, ['./missing.js', new URL('./missing.ts', repositoryParent).href]);
});

test('preserves the original missing-module error when the TypeScript sibling is absent', async () => {
  const original = resolutionError('ERR_MODULE_NOT_FOUND', 'original JavaScript miss');
  let calls = 0;
  await assert.rejects(
    resolve('./absent.js', { parentURL: repositoryParent }, async () => {
      calls += 1;
      if (calls === 1) throw original;
      throw resolutionError('ERR_MODULE_NOT_FOUND', 'fallback TypeScript miss');
    }),
    (error) => error === original,
  );
  assert.equal(calls, 2);
});

test('does not alter dependency or outside-repository resolution', async (t) => {
  await t.test('bare dependency', async () => {
    const original = resolutionError();
    let calls = 0;
    await assert.rejects(
      resolve('missing-package', { parentURL: repositoryParent }, async () => {
        calls += 1;
        throw original;
      }),
      (error) => error === original,
    );
    assert.equal(calls, 1);
  });

  await t.test('relative import from outside the repository', async () => {
    const original = resolutionError();
    let calls = 0;
    await assert.rejects(
      resolve(
        './missing.js',
        { parentURL: pathToFileURL('/tmp/tanduna-loader-external/parent.mjs').href },
        async () => {
          calls += 1;
          throw original;
        },
      ),
      (error) => error === original,
    );
    assert.equal(calls, 1);
  });
});

test('propagates non-missing resolution errors without a fallback', async () => {
  const original = resolutionError('ERR_UNSUPPORTED_DIR_IMPORT', 'directory import is unsupported');
  let calls = 0;
  await assert.rejects(
    resolve('./directory.js', { parentURL: repositoryParent }, async () => {
      calls += 1;
      throw original;
    }),
    (error) => error === original,
  );
  assert.equal(calls, 1);
});
