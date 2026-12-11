/**
 * Short-lived cache for anonymous public reads (the landing and the quest board), kept in the
 * Worker isolate's memory. Every visit used to read hundreds of rows from Postgres; within the
 * window, visits served by the same isolate reuse one answer instead.
 *
 * The cache belongs to the isolate, not to an app instance: with Hyperdrive, getApp() builds a
 * new app (and pools) for every request, so a per-app cache would never hit. Only anonymous,
 * public answers may be stored here; anything that depends on the viewer stays per request.
 *
 * Only settled values are stored: a pending read belongs to the request that started it, and a
 * Worker must not hand one request's promise to another. A failed read is never stored, so the
 * next visit tries the database again.
 */
export const PUBLIC_READ_TTL_MS = 30_000;

let cache = new Map<string, { storedAt: number; value: unknown }>();

export async function cachedPublicRead<T>(key: string, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  // A mutation replaces this map. A slow earlier read can then only fill the retired map.
  const current = cache;
  const hit = current.get(key);
  if (hit && now() - hit.storedAt < PUBLIC_READ_TTL_MS) return hit.value as T;
  const value = await load();
  current.set(key, { storedAt: now(), value });
  return value;
}

/** Invalidate this isolate's board and counts after a change to public work. */
export function clearPublicReadCache(): void {
  cache = new Map();
}
