import { createHash } from 'node:crypto';
import { DomainError } from '@multiplayer/domain';

export interface FeedbackInput {
  nonce: string;
  message: string;
  email?: string;
}
/** Host-only context. Never bind this argument from a visitor's JSON or untrusted forwarding header. */
export interface FeedbackContext {
  clientAddress: string;
}
export interface FeedbackResult {
  nonce: string;
  status: 'SENT' | 'PENDING' | 'REJECTED';
}
export interface FeedbackReceipt {
  id: string;
  number: number;
}
export interface FeedbackPayload {
  nonce: string;
  message: string;
  email: string | null;
}
export interface FeedbackAdapter {
  binding: string;
  create(input: FeedbackPayload): Promise<FeedbackReceipt>;
  find(input: FeedbackPayload): Promise<FeedbackReceipt | null>;
}
/** Only adapters that know no issue POST succeeded may throw this error. */
export class FeedbackNotSent extends Error {
  constructor() {
    super('Feedback was not sent');
    this.name = 'FeedbackNotSent';
  }
}
export const FEEDBACK_TOPIC = 'site.feedback';
export const FEEDBACK_CONTROL_TOPIC = 'site.feedback.control';
export const FEEDBACK_CONTROL_ID = 'feedback:reconciliation-budget';
/** Sliding one-minute global budget. A claim is spent even if the provider read fails. */
export function claimFeedbackReconciliationBudget(previous: number[], at: number): number[] | null {
  const active = previous.filter((time) => time > at - 60_000);
  return active.length >= 6 ? null : [...active, at];
}
export const FEEDBACK_CHECK_INTERVAL_MS = 60_000;
export interface FeedbackRecord {
  input: FeedbackPayload;
  addressBucket: string;
  binding: string;
  status: FeedbackResult['status'];
  createdAt: number;
  nextCheckAt: number;
  receipt: FeedbackReceipt | null;
}
export interface FeedbackStore {
  admit(
    input: FeedbackPayload,
    addressBucket: string,
    binding: string,
    at: number,
  ): Promise<{ record: FeedbackRecord; dispatch: boolean }>;
  claimCheck(
    nonce: string,
    binding: string,
    at: number,
  ): Promise<{ record: FeedbackRecord; check: boolean }>;
  settle(
    nonce: string,
    status: 'SENT' | 'REJECTED',
    receipt: FeedbackReceipt | null,
  ): Promise<FeedbackRecord>;
}
export function feedbackNonce(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  )
    throw new DomainError('INVALID_INPUT', 'Use a new feedback receipt');
  return value.toLowerCase();
}
export function parseFeedback(input: FeedbackInput): FeedbackPayload {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !['nonce', 'message', 'email'].includes(key))
  )
    throw new DomainError('INVALID_INPUT', 'Invalid feedback fields');
  const nonce = feedbackNonce(input.nonce);
  if (
    typeof input.message !== 'string' ||
    input.message.trim().length === 0 ||
    input.message.length > 4000 ||
    input.message.includes('\0')
  )
    throw new DomainError('INVALID_INPUT', 'Enter a message of at most 4000 characters');
  if (input.email !== undefined && typeof input.email !== 'string')
    throw new DomainError('INVALID_INPUT', 'Enter a valid email or leave it empty');
  const email = input.email === undefined || input.email === '' ? null : input.email;
  if (
    email !== null &&
    (typeof email !== 'string' ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      Array.from(email).some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ))
  )
    throw new DomainError('INVALID_INPUT', 'Enter a valid email or leave it empty');
  return { nonce, message: input.message, email };
}
export function feedbackAddress(context: FeedbackContext): string {
  if (
    !context ||
    typeof context.clientAddress !== 'string' ||
    context.clientAddress.length === 0 ||
    context.clientAddress.length > 200
  )
    throw new DomainError('INVALID_INPUT', 'Missing feedback request context');
  // Pseudonymous grouping only, not anonymization; this value is never sent to the provider.
  return createHash('sha256').update(`feedback-address:${context.clientAddress}`).digest('hex');
}
export function requireFeedbackAdapter(adapter: FeedbackAdapter | undefined): FeedbackAdapter {
  if (!adapter) throw new DomainError('INVALID_STATE', 'Feedback is unavailable');
  return adapter;
}
export function assertFeedbackReplay(
  record: FeedbackRecord,
  input: FeedbackPayload,
  binding: string,
): void {
  if (
    record.input.message !== input.message ||
    record.input.email !== input.email ||
    record.input.nonce !== input.nonce
  )
    throw new DomainError('CONFLICT', 'This feedback receipt belongs to a different message');
  if (record.binding !== binding)
    throw new DomainError('INVALID_STATE', 'Feedback recovery is unavailable');
}
export function newFeedbackRecord(
  input: FeedbackPayload,
  addressBucket: string,
  binding: string,
  at: number,
  recent: FeedbackRecord[],
): FeedbackRecord {
  const global = recent.filter((row) => row.createdAt > at - 60 * 60_000);
  const address = global.filter(
    (row) => row.addressBucket === addressBucket && row.createdAt > at - 10 * 60_000,
  );
  if (global.length >= 30 || address.length >= 3) {
    const globalReset =
      global.length >= 30 ? Math.min(...global.map((row) => row.createdAt)) + 60 * 60_000 : at;
    const addressReset =
      address.length >= 3 ? Math.min(...address.map((row) => row.createdAt)) + 10 * 60_000 : at;
    throw new DomainError(
      'QUOTA_EXCEEDED',
      'Too much feedback has been submitted. Please try later.',
      {
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((Math.max(globalReset, addressReset) - at) / 1000),
        ),
      },
    );
  }
  return {
    input,
    addressBucket,
    binding,
    createdAt: at,
    nextCheckAt: at + FEEDBACK_CHECK_INTERVAL_MS,
    status: 'PENDING',
    receipt: null,
  };
}
function result(record: FeedbackRecord): FeedbackResult {
  return { nonce: record.input.nonce, status: record.status };
}
function validReceipt(receipt: FeedbackReceipt): boolean {
  return (
    typeof receipt?.id === 'string' &&
    /^[1-9][0-9]*$/.test(receipt.id) &&
    Number.isSafeInteger(receipt.number) &&
    receipt.number > 0
  );
}
export async function submitFeedback(
  store: FeedbackStore,
  configured: FeedbackAdapter | undefined,
  raw: FeedbackInput,
  context: FeedbackContext,
): Promise<FeedbackResult> {
  const input = parseFeedback(raw);
  const address = feedbackAddress(context);
  const adapter = requireFeedbackAdapter(configured);
  const admitted = await store.admit(input, address, adapter.binding, Date.now());
  if (!admitted.dispatch) return result(admitted.record);
  let receipt: FeedbackReceipt;
  try {
    receipt = await adapter.create(input);
    if (!validReceipt(receipt)) return result(admitted.record);
  } catch (error) {
    if (error instanceof FeedbackNotSent)
      return result(await store.settle(input.nonce, 'REJECTED', null));
    return result(admitted.record);
  }
  // A failed durable confirmation leaves the already committed PENDING claim; no issue re-POST.
  return result(await store.settle(input.nonce, 'SENT', receipt));
}
export async function getFeedbackStatus(
  store: FeedbackStore,
  configured: FeedbackAdapter | undefined,
  rawNonce: string,
): Promise<FeedbackResult> {
  const nonce = feedbackNonce(rawNonce);
  const adapter = requireFeedbackAdapter(configured);
  const claimed = await store.claimCheck(nonce, adapter.binding, Date.now());
  if (!claimed.check) return result(claimed.record);
  let found: FeedbackReceipt | null;
  try {
    found = await adapter.find(claimed.record.input);
  } catch {
    return result(claimed.record);
  }
  if (!found || !validReceipt(found)) return result(claimed.record);
  return result(await store.settle(nonce, 'SENT', found));
}
