import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalObjectStore, createMemoryObjectStore } from '../src/index.js';

const tempDirs: string[] = [];
async function temporaryDirectory() {
  const directory = await mkdtemp(path.join(tmpdir(), 'tanduna-storage-'));
  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('object store', () => {
  it('puts, gets, and signs a URL', async () => {
    const store = createMemoryObjectStore();
    const bytes = new TextEncoder().encode('run-log');
    await store.put('runs/r1/log.txt', bytes, 'text/plain');
    const got = await store.get('runs/r1/log.txt');
    expect(got?.contentType).toBe('text/plain');
    expect(new TextDecoder().decode(got?.bytes)).toBe('run-log');
    expect(await store.signedUrl('runs/r1/log.txt', 60)).toContain('memory://runs/r1/log.txt');
  });
});

describe('object key boundaries', () => {
  const invalidKeys = [
    '', '.', '..', '../outside', 'runs/../../outside', 'runs/../outside', '/outside',
    'C:/outside', 'C:outside', 'runs\\outside', 'runs/./log', 'runs//log', 'runs/',
    'runs/\0log', 'runs/log.meta.json', 'runs/log.META.JSON', 'runs/log.meta.json/child',
    'runs/log.', 'runs/log ',
  ];

  for (const mode of ['memory', 'local'] as const) {
    it(`${mode} rejects invalid keys in every operation`, async () => {
      const store = mode === 'memory' ? createMemoryObjectStore() : createLocalObjectStore(await temporaryDirectory());
      for (const key of invalidKeys) {
        await expect(store.put(key, new Uint8Array([1]), 'text/plain')).rejects.toThrow('Invalid object key');
        await expect(store.get(key)).rejects.toThrow('Invalid object key');
        await expect(store.signedUrl(key, 60)).rejects.toThrow('Invalid object key');
      }
    });
  }

  it('preserves outside bytes against traversal and absolute-key reads and writes', async () => {
    const directory = await temporaryDirectory();
    const outside = path.join(directory, 'outside');
    await writeFile(outside, 'private');
    await writeFile(`${outside}.meta.json`, JSON.stringify({ contentType: 'text/plain' }));
    const store = createLocalObjectStore(path.join(directory, 'objects'));
    for (const key of ['../outside', outside]) {
      await expect(store.get(key)).rejects.toThrow('Invalid object key');
      await expect(store.put(key, new Uint8Array([0]), 'text/plain')).rejects.toThrow('Invalid object key');
    }
    expect(await readFile(outside, 'utf8')).toBe('private');
  });

  it('round-trips and overwrites nested binary objects while reserving metadata paths', async () => {
    const root = path.join(await temporaryDirectory(), 'objects');
    const store = createLocalObjectStore(root);
    const key = 'runs/r1/log.bin';
    expect(await store.get(key)).toBeNull();
    await store.put(key, new Uint8Array([0, 255, 128, 10]), 'application/octet-stream');
    expect(Array.from((await store.get(key))!.bytes)).toEqual([0, 255, 128, 10]);
    expect((await store.get(key))?.contentType).toBe('application/octet-stream');
    expect(await store.signedUrl(key, 60)).toBe('/api/v1/objects/runs%2Fr1%2Flog.bin');
    expect(await store.get('other/missing.bin')).toBeNull();
    await expect(store.get(`${key}.meta.json`)).rejects.toThrow('Invalid object key');
    await expect(store.put(`${key}.meta.json`, new Uint8Array([0]), 'text/plain')).rejects.toThrow('Invalid object key');
    await store.put(key, new Uint8Array([5]), 'test/binary');
    expect(Array.from((await store.get(key))!.bytes)).toEqual([5]);
    expect((await store.get(key))?.contentType).toBe('test/binary');
  });

  for (const link of ['parent', 'object', 'metadata', 'dangling-object', 'root'] as const) {
    it(`rejects an existing ${link} symlink without reading or overwriting its target`, async () => {
      const directory = await temporaryDirectory();
      const root = path.join(directory, 'objects');
      const outside = path.join(directory, 'outside');
      await mkdir(outside);
      await writeFile(path.join(outside, 'log'), 'private');
      await writeFile(path.join(outside, 'log.meta.json'), JSON.stringify({ contentType: 'private/type' }));
      if (link === 'root') {
        await symlink(outside, root, 'dir');
      } else {
        await mkdir(root);
      }
      const key = link === 'parent' ? 'linked/log' : 'log';
      if (link === 'parent') await symlink(outside, path.join(root, 'linked'), 'dir');
      if (link === 'object') await symlink(path.join(outside, 'log'), path.join(root, 'log'));
      if (link === 'dangling-object') await symlink(path.join(outside, 'missing'), path.join(root, 'log'));
      if (link === 'metadata') {
        await writeFile(path.join(root, 'log'), 'original');
        await symlink(path.join(outside, 'log.meta.json'), path.join(root, 'log.meta.json'));
      }
      const store = createLocalObjectStore(root);
      await expect(store.get(key)).rejects.toThrow('Unsafe object path');
      await expect(store.put(key, new Uint8Array([0]), 'text/plain')).rejects.toThrow('Unsafe object path');
      await expect(store.signedUrl(key, 60)).rejects.toThrow('Unsafe object path');
      expect(await readFile(path.join(outside, 'log'), 'utf8')).toBe('private');
      expect(JSON.parse(await readFile(path.join(outside, 'log.meta.json'), 'utf8'))).toEqual({ contentType: 'private/type' });
      if (link === 'metadata') expect(await readFile(path.join(root, 'log'), 'utf8')).toBe('original');
      if (link === 'dangling-object') await expect(readFile(path.join(outside, 'missing'))).rejects.toMatchObject({ code: 'ENOENT' });
    });
  }
});
