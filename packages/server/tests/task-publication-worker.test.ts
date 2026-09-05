import { describe, expect, it, vi } from 'vitest';
import {
  runTaskPublicationWorker,
  type TaskReviewQueueItem,
} from '../src/task-publication-worker.js';
import type { TaskPublication } from '../src/task-publication-types.js';

function item(
  id: string,
  reviewStatus: TaskReviewQueueItem['reviewStatus'] = 'PENDING',
  retryAfter: number | null = null,
): TaskReviewQueueItem {
  return { id, projectId: 'project-1', status: 'SUBMITTED', reviewStatus, retryAfter };
}
function result(id: string, status: TaskPublication['review']['status']): TaskPublication {
  return { id, review: { status } } as TaskPublication;
}

describe('ordinary scheduled task publication worker', () => {
  it('does no queue or provider work while disabled', async () => {
    const host = { listDue: vi.fn(), review: vi.fn() };
    expect(await runTaskPublicationWorker(host)).toEqual([]);
    expect(host.listDue).not.toHaveBeenCalled();
    expect(host.review).not.toHaveBeenCalled();
  });
  it('reviews pending and expired attempts sequentially within a bounded batch', async () => {
    let inFlight = 0;
    const order: string[] = [];
    const listDue = vi.fn(async () => [
      item('pending'),
      item('expired', 'RUNNING', 99),
      item('extra'),
    ]);
    const review = vi.fn(async (id: string) => {
      expect(inFlight).toBe(0);
      inFlight++;
      await Promise.resolve();
      order.push(id);
      inFlight--;
      return result(id, id === 'pending' ? 'PASSED' : 'CHANGES_REQUESTED');
    });
    expect(
      await runTaskPublicationWorker(
        { listDue, review },
        { enabled: true, batchSize: 2, now: () => 100 },
      ),
    ).toEqual([
      { publicationId: 'pending', outcome: 'PASSED' },
      { publicationId: 'expired', outcome: 'CHANGES_REQUESTED' },
    ]);
    expect(listDue).toHaveBeenCalledWith(2, 100);
    expect(order).toEqual(['pending', 'expired']);
  });
  it('does not repeatedly consume completed, failed, non-expired or duplicate records', async () => {
    const review = vi.fn(async (id: string) => result(id, 'PENDING'));
    const items = [
      item('running', 'RUNNING', 101),
      item('unknown-start', 'RUNNING'),
      item('failed', 'FAILED'),
      item('changes', 'CHANGES_REQUESTED'),
      item('passed', 'PASSED'),
      { ...item('published'), status: 'PUBLISHED' as const },
      item('pending'),
      item('pending'),
    ];
    expect(
      await runTaskPublicationWorker(
        { listDue: async () => items, review },
        { enabled: true, batchSize: 10, now: () => 100 },
      ),
    ).toEqual([{ publicationId: 'pending', outcome: 'PENDING' }]);
    expect(review).toHaveBeenCalledTimes(1);
  });
  it('reports persistence/CAS failures without fabricating review evidence and continues the bounded batch', async () => {
    const review = vi.fn(async (id: string) => {
      if (id === 'first') throw new Error('storage-specific details');
      return result(id, 'FAILED');
    });
    expect(
      await runTaskPublicationWorker(
        { listDue: async () => [item('first'), item('second')], review },
        { enabled: true },
      ),
    ).toEqual([
      { publicationId: 'first', outcome: 'ERROR' },
      { publicationId: 'second', outcome: 'FAILED' },
    ]);
  });
  it.each([0, 11, -1, 1.5, NaN])(
    'rejects invalid batch size %s before querying',
    async (batchSize) => {
      const host = { listDue: vi.fn(), review: vi.fn() };
      await expect(runTaskPublicationWorker(host, { enabled: true, batchSize })).rejects.toThrow(
        'batch',
      );
      expect(host.listDue).not.toHaveBeenCalled();
    },
  );
  it('stops a sweep on cancellation before another item starts', async () => {
    const controller = new AbortController();
    const review = vi.fn(async (id: string) => {
      controller.abort();
      return result(id, 'PASSED');
    });
    expect(
      await runTaskPublicationWorker(
        { listDue: async () => [item('first'), item('second')], review },
        { enabled: true, signal: controller.signal },
      ),
    ).toHaveLength(1);
    expect(review).toHaveBeenCalledTimes(1);
  });
});
