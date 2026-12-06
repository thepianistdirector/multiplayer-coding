import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import {
  assertFeedbackReplay,
  claimFeedbackReconciliationBudget,
  FEEDBACK_CONTROL_TOPIC,
  FEEDBACK_CONTROL_ID,
  FEEDBACK_CHECK_INTERVAL_MS,
  FEEDBACK_TOPIC,
  newFeedbackRecord,
  type FeedbackRecord,
  type FeedbackStore,
} from './feedback.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

export function fileFeedbackStore(app: MultiplayerApp): FeedbackStore {
  const id = (nonce: string) => `feedback:${nonce}`;
  const find = (nonce: string): FeedbackRecord => {
    const row = app.db.outbox.find((item) => item.id === id(nonce) && item.type === FEEDBACK_TOPIC);
    if (!row) throw new DomainError('NOT_FOUND', 'Feedback not found');
    return structuredClone(row.payload) as FeedbackRecord;
  };
  async function save(record: FeedbackRecord, budget?: number[]): Promise<void> {
    const row = {
      id: id(record.input.nonce),
      type: FEEDBACK_TOPIC,
      payload: record,
      createdAt: record.createdAt,
    };
    const replacements: typeof app.db.outbox = [row];
    if (budget)
      replacements.push({
        id: FEEDBACK_CONTROL_ID,
        type: FEEDBACK_CONTROL_TOPIC,
        payload: budget,
        createdAt:
          app.db.outbox.find((item) => item.id === FEEDBACK_CONTROL_ID)?.createdAt ??
          record.createdAt,
      });
    const outbox = [
      ...app.db.outbox.filter(
        (item) => !replacements.some((replacement) => item.id === replacement.id),
      ),
      ...replacements,
    ];
    await taskPublicationPersistence(app)({ ...app.db, outbox }, () => {
      app.db.outbox = outbox;
    });
  }
  return {
    admit: (input, address, binding, at) =>
      withTaskPublicationWrite(app, async () => {
        const existing = app.db.outbox.find((row) => row.id === id(input.nonce));
        if (existing) {
          const record = find(input.nonce);
          assertFeedbackReplay(record, input, binding);
          return { record, dispatch: false };
        }
        const recent = app.db.outbox
          .filter((row) => row.type === FEEDBACK_TOPIC && row.createdAt > at - 60 * 60_000)
          .map((row) => row.payload as FeedbackRecord);
        const record = newFeedbackRecord(input, address, binding, at, recent);
        await save(record);
        return { record: structuredClone(record), dispatch: true };
      }),
    claimCheck: (nonce, binding, at) =>
      withTaskPublicationWrite(app, async () => {
        const record = find(nonce);
        assertFeedbackReplay(record, record.input, binding);
        if (record.status !== 'PENDING' || record.nextCheckAt > at) return { record, check: false };
        const control = app.db.outbox.find(
          (item) => item.id === FEEDBACK_CONTROL_ID && item.type === FEEDBACK_CONTROL_TOPIC,
        );
        const budget = claimFeedbackReconciliationBudget(
          (control?.payload as number[] | undefined) ?? [],
          at,
        );
        if (budget === null) return { record, check: false };
        record.nextCheckAt = at + FEEDBACK_CHECK_INTERVAL_MS;
        await save(record, budget);
        return { record, check: true };
      }),
    settle: (nonce, status, receipt) =>
      withTaskPublicationWrite(app, async () => {
        const record = find(nonce);
        if (record.status === 'PENDING') {
          record.status = status;
          record.receipt = receipt;
          await save(record);
        }
        return record;
      }),
  };
}
