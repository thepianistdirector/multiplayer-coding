import type { TaskPublication } from './task-publication-types.js';

export interface TaskReviewQueueItem {
  id: string;
  projectId: string;
  status: TaskPublication['status'];
  reviewStatus: TaskPublication['review']['status'];
  retryAfter: number | null;
}
export interface TaskPublicationWorkerHost {
  listDue(limit: number, now: number): Promise<readonly TaskReviewQueueItem[]>;
  /** Existing application mutation performs capability checks and attempt CAS. */
  review(publicationId: string): Promise<TaskPublication>;
}
export interface TaskPublicationWorkerOutcome {
  publicationId: string;
  outcome: 'PASSED' | 'CHANGES_REQUESTED' | 'FAILED' | 'PENDING' | 'RUNNING' | 'ERROR';
}
export function isTaskReviewDue(item: TaskReviewQueueItem, now: number): boolean {
  return (
    item.status === 'SUBMITTED' &&
    (item.reviewStatus === 'PENDING' ||
      (item.reviewStatus === 'RUNNING' && item.retryAfter !== null && item.retryAfter <= now))
  );
}

/** One bounded sequential sweep. No voting, approval, publication, migrations or scheduling. */
export async function runTaskPublicationWorker(
  host: TaskPublicationWorkerHost,
  options: { enabled?: boolean; batchSize?: number; now?: () => number; signal?: AbortSignal } = {},
): Promise<readonly TaskPublicationWorkerOutcome[]> {
  if (!options.enabled) return [];
  const batchSize = options.batchSize ?? 2;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10)
    throw new TypeError('Review batch size must be 1–10');
  const clock = options.now ?? Date.now;
  const now = clock();
  if (options.signal?.aborted) return [];
  const candidates = await host.listDue(batchSize, now);
  const seen = new Set<string>();
  const results: TaskPublicationWorkerOutcome[] = [];
  for (const item of candidates) {
    if (options.signal?.aborted || results.length >= batchSize) break;
    if (seen.has(item.id) || !isTaskReviewDue(item, clock())) continue;
    seen.add(item.id);
    try {
      const publication = await host.review(item.id);
      results.push({ publicationId: item.id, outcome: publication.review.status });
    } catch {
      // Error details may include infrastructure/account information; persistence owns the review state.
      results.push({ publicationId: item.id, outcome: 'ERROR' });
    }
  }
  return results;
}
