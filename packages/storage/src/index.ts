import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface ObjectStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<{ key: string }>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  signedUrl(key: string, expiresInSeconds: number): Promise<string>;
}

export function createMemoryObjectStore(): ObjectStore {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    async put(key, bytes, contentType) {
      objects.set(key, { bytes, contentType });
      return { key };
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async signedUrl(key, expiresInSeconds) {
      if (!objects.has(key)) throw new Error('object not found');
      return `memory://${key}?exp=${expiresInSeconds}`;
    },
  };
}

export function createLocalObjectStore(rootDir: string): ObjectStore {
  return {
    async put(key, bytes, contentType) {
      const file = path.join(rootDir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
      await writeFile(`${file}.meta.json`, JSON.stringify({ contentType }));
      return { key };
    },
    async get(key) {
      try {
        const file = path.join(rootDir, key);
        const bytes = await readFile(file);
        const meta = JSON.parse(await readFile(`${file}.meta.json`, 'utf8')) as { contentType: string };
        return { bytes, contentType: meta.contentType };
      } catch {
        return null;
      }
    },
    async signedUrl(key) {
      return `/api/v1/objects/${encodeURIComponent(key)}`;
    },
  };
}

export function createObjectStore(mode: 'local' | 'r2' | 'memory', rootDir = '.data/objects'): ObjectStore {
  if (mode === 'memory') return createMemoryObjectStore();
  return createLocalObjectStore(rootDir);
}
