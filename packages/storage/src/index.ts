import { constants } from 'node:fs';
import { lstat, mkdir, open } from 'node:fs/promises';
import path from 'node:path';

export interface ObjectStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<{ key: string }>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  signedUrl(key: string, expiresInSeconds: number): Promise<string>;
}

const METADATA_SUFFIX = '.meta.json';

function validateKey(key: string): string[] {
  const segments = key.split('/');
  if (
    path.isAbsolute(key) || path.win32.isAbsolute(key) || /[\\\0:]/.test(key) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..' ||
      /[. ]$/.test(segment) || segment.toLowerCase().endsWith(METADATA_SUFFIX))
  ) {
    throw new Error('Invalid object key');
  }
  return segments;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function checkPath(file: string, directory: boolean): Promise<boolean> {
  try {
    const stat = await lstat(file);
    if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error('Unsafe object path');
    }
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

async function writeObjectFile(file: string, bytes: Uint8Array | string): Promise<void> {
  const handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
  try {
    await handle.writeFile(bytes);
  } finally {
    await handle.close();
  }
}

async function readObjectFile(file: string): Promise<Buffer> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export function createMemoryObjectStore(): ObjectStore {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    async put(key, bytes, contentType) {
      validateKey(key);
      objects.set(key, { bytes, contentType });
      return { key };
    },
    async get(key) {
      validateKey(key);
      return objects.get(key) ?? null;
    },
    async signedUrl(key, expiresInSeconds) {
      validateKey(key);
      if (!objects.has(key)) throw new Error('object not found');
      return `memory://${key}?exp=${expiresInSeconds}`;
    },
  };
}

export function createLocalObjectStore(rootDir: string): ObjectStore {
  const root = path.resolve(rootDir);
  // The configured root and its ancestors must be owned by the host. Reject
  // existing links within the store; this is not isolation from a local process
  // concurrently renaming parent directories.
  async function objectPath(key: string, create: boolean): Promise<string> {
    const segments = validateKey(key);
    const file = path.resolve(root, ...segments);
    const relative = path.relative(root, file);
    if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || relative === '..') {
      throw new Error('Invalid object key');
    }
    if (!await checkPath(root, true)) {
      if (!create) return file;
      await mkdir(root, { recursive: true });
      await checkPath(root, true);
    }
    let parent = root;
    for (const segment of segments.slice(0, -1)) {
      parent = path.join(parent, segment);
      if (!await checkPath(parent, true)) {
        if (!create) return file;
        try {
          await mkdir(parent);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
        await checkPath(parent, true);
      }
    }
    await checkPath(file, false);
    await checkPath(`${file}${METADATA_SUFFIX}`, false);
    return file;
  }
  return {
    async put(key, bytes, contentType) {
      const file = await objectPath(key, true);
      await writeObjectFile(file, bytes);
      await writeObjectFile(`${file}${METADATA_SUFFIX}`, JSON.stringify({ contentType }));
      return { key };
    },
    async get(key) {
      const file = await objectPath(key, false);
      try {
        const bytes = await readObjectFile(file);
        const meta = JSON.parse((await readObjectFile(`${file}${METADATA_SUFFIX}`)).toString('utf8')) as { contentType: string };
        return { bytes, contentType: meta.contentType };
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async signedUrl(key) {
      await objectPath(key, false);
      return `/api/v1/objects/${encodeURIComponent(key)}`;
    },
  };
}

export function createObjectStore(mode: 'local' | 'r2' | 'memory', rootDir = '.data/objects'): ObjectStore {
  if (mode === 'memory') return createMemoryObjectStore();
  return createLocalObjectStore(rootDir);
}
