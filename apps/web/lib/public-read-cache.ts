/**
 * Short-lived cache for anonymous public reads (the landing and the quest board), kept in the
 * Worker isolate's memory. Every visit used to read hundreds of rows from Postgres; within the
 * window, visits served by the same isolate reuse one answer instead.
 *
 * Only settled values are stored: a pending read belongs to the request that started it, and a
 * Worker must not hand one request's promise to another. A failed read is never stored, so the
 * next visit tries the database again. Entries are per app instance (a WeakMap key), so a test
 * double or a rebuilt app never sees another instance's rows.
 */
export const PUBLIC_READ_TTL_MS = 30_000;

type Entry = { storedAt: number; value: unknown };

const caches = new WeakMap<object, Map<string, Entry>>();

export async function cachedPublicRead<T>(
  owner: object,
  key: string,
  load: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  let cache = caches.get(owner);
  if (!cache) {
    cache = new Map();
    caches.set(owner, cache);
  }
  const hit = cache.get(key);
  if (hit && now() - hit.storedAt < PUBLIC_READ_TTL_MS) return hit.value as T;
  const value = await load();
  cache.set(key, { storedAt: now(), value });
  return value;
}
