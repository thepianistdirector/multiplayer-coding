import type { ReviewQueueItem } from '@multiplayer/server';

/** One page of the queue as the server hands it out: up to 100 heads and where the next page starts. */
export interface QueuePage {
  items: ReviewQueueItem[];
  nextCursor: string | null;
}

/** A page of the queue, read for one viewer. A stale or mistyped page link starts again from the oldest. */
export async function readQueuePage(
  read: (options: { after?: string }) => Promise<QueuePage>,
  after: string | string[] | undefined,
): Promise<QueuePage & { later: boolean }> {
  const cursor = typeof after === 'string' && after !== '' ? after : undefined;
  if (cursor !== undefined) {
    try {
      return { ...(await read({ after: cursor })), later: true };
    } catch (error) {
      if ((error as { code?: unknown }).code !== 'INVALID_INPUT') throw error;
    }
  }
  return { ...(await read({})), later: false };
}

/** Where the next page of a queue lives, or null on the last one. */
export function nextPageHref(path: string, nextCursor: string | null): string | null {
  return nextCursor === null ? null : `${path}?after=${encodeURIComponent(nextCursor)}`;
}

/** How long a passed pull request has waited, in the largest whole unit. */
export function waitedFor(passedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - passedAt) / 60_000));
  if (minutes === 0) return 'under a minute';
  if (minutes < 60) return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
}
