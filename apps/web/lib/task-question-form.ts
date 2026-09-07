import type { CreateTaskQuestionInput, RecordTaskQuestionDecisionInput } from '@multiplayer/server';

export type Disposition = RecordTaskQuestionDecisionInput['disposition'];
export interface AskDraft {
  question: string;
  blockedWork: string;
  channelId: string;
  contextUrl: string;
  expectedTaskRevision: string;
  nonce: string;
  expectedUsername: string;
}
export interface AnswerDraft {
  disposition: string;
  answer: string;
  poll: string;
  expectedDecisionRevision: string;
  nonce: string;
  expectedUsername: string;
}
export interface QuestionFieldError {
  field: string;
  message: string;
}
export type QuestionActionState<D> =
  | { status: 'idle' }
  | { status: 'invalid'; draft: D; errors: QuestionFieldError[] }
  | {
      status: 'rejected';
      draft: D;
      reason: 'conflict' | 'unavailable' | 'unconfirmed' | 'invalid';
      message: string;
    };
export type AskState = QuestionActionState<AskDraft>;
export type AnswerState = QuestionActionState<AnswerDraft>;
export type QuestionAction<D> = (
  previous: QuestionActionState<D>,
  data: FormData,
) => Promise<QuestionActionState<D>>;

export interface TaskQuestionAnswerDto {
  id: string;
  sequence: number;
  disposition: Disposition;
  answer: string;
  by: string;
  at: string;
  atIso: string;
  poll: {
    href: string;
    revision: number;
    status: 'Approved' | 'Rejected';
    optionKey: string | null;
  } | null;
}
export interface TaskQuestionDto {
  id: string;
  taskRevision: number;
  currentTaskRevision: number;
  matchesCurrentTaskRevision: boolean;
  question: string;
  blockedWork: string;
  contextUrl: string | null;
  channel: { name: string; href: string } | null;
  askedBy: string;
  askedAt: string;
  askedAtIso: string;
  decisionRevision: number;
  latest: TaskQuestionAnswerDto | null;
}
export type QuestionReadState =
  | { status: 'loaded'; taskRevision: number; question: TaskQuestionDto | null; canSubmit: boolean }
  | { status: 'failed'; message: string };
export interface TaskQuestionsData {
  slug: string;
  taskId: string;
  questions: TaskQuestionDto[];
  questionsNext: string | null;
  selected: TaskQuestionDto | null;
  history: { items: TaskQuestionAnswerDto[]; next: string | null } | null;
  questionsAfter: string | undefined;
  historyAfter: string | undefined;
  showingHistory: boolean;
  canAsk: boolean;
  canAnswer: boolean;
  ask: {
    taskRevision: number;
    nonce: string;
    expectedUsername: string;
    channels: { id: string; name: string }[];
  } | null;
  answer: {
    questionId: string;
    expectedDecisionRevision: number;
    nonce: string;
    expectedUsername: string;
  } | null;
}

const ASK_FIELDS = [
  'question',
  'blockedWork',
  'channelId',
  'contextUrl',
  'expectedTaskRevision',
  'nonce',
  'expectedUsername',
] as const;
const ANSWER_FIELDS = [
  'disposition',
  'answer',
  'poll',
  'expectedDecisionRevision',
  'nonce',
  'expectedUsername',
] as const;
export function readAskDraft(data: FormData): AskDraft {
  return {
    question: stringField(data, 'question'),
    blockedWork: stringField(data, 'blockedWork'),
    channelId: stringField(data, 'channelId'),
    contextUrl: stringField(data, 'contextUrl'),
    expectedTaskRevision: stringField(data, 'expectedTaskRevision'),
    nonce: stringField(data, 'nonce'),
    expectedUsername: stringField(data, 'expectedUsername'),
  };
}
export function readAnswerDraft(data: FormData): AnswerDraft {
  return {
    disposition: stringField(data, 'disposition'),
    answer: stringField(data, 'answer'),
    poll: stringField(data, 'poll'),
    expectedDecisionRevision: stringField(data, 'expectedDecisionRevision'),
    nonce: stringField(data, 'nonce'),
    expectedUsername: stringField(data, 'expectedUsername'),
  };
}
function stringField(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value : '';
}
export function questionUnconfirmed<D>(draft: D): QuestionActionState<D> {
  return {
    status: 'rejected',
    draft,
    reason: 'unconfirmed',
    message: 'This submission could not be confirmed.',
  };
}
function fieldsAreClosed(data: FormData, allowed: readonly string[]): boolean {
  for (const key of data.keys()) {
    // React adds these transport fields to progressive-enhancement submissions.
    if (key.startsWith('$ACTION_')) continue;
    if (
      !allowed.includes(key) ||
      data.getAll(key).length !== 1 ||
      typeof data.get(key) !== 'string'
    )
      return false;
  }
  return allowed.every((key) => data.getAll(key).length === 1 && typeof data.get(key) === 'string');
}
export function validQuestionText(value: string, limit: number): boolean {
  if (!value.trim() || value.includes('\0') || [...value].length > limit) return false;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}
export function validQuestionUrl(value: string): boolean {
  if (
    !validQuestionText(value, 2048) ||
    /[\s\\]/u.test(value) ||
    !/^https?:\/\/[^/@?#]+(?:[/?#]|$)/i.test(value) ||
    [...value].some((character) => character.charCodeAt(0) < 32)
  )
    return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch {
    return false;
  }
}
function revision(value: string, min: number): number | null {
  if (!/^(0|[1-9]\d*)$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min ? n : null;
}
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
const ID = /^[A-Za-z0-9_-]{1,300}$/;
export function taskQuestionPath(slug: string, taskId: string): string {
  return `/p/${encodeURIComponent(slug)}/tasks/${encodeURIComponent(taskId)}`;
}
/** Same-project web poll reference only; URL normalization must not repair hostile input. */
export function parseProjectPollReference(
  value: string,
  slug: string,
  origin: string,
): string | null {
  if (!validQuestionText(value, 2048) || /[\s\\?#]/u.test(value) || /%2f|%5c|%2e/i.test(value))
    return null;
  try {
    if (!value.startsWith('/') && !/^https?:\/\//i.test(value)) return null;
    if (value.startsWith('//')) return null;
    const url = new URL(value, origin);
    if (
      url.origin !== new URL(origin).origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    const match = /^\/p\/([^/]+)\/proposals\/([A-Za-z0-9_-]{1,300})$/.exec(url.pathname);
    if (!match || decodeURIComponent(match[1]!) !== slug) return null;
    // Do not let the URL parser silently remove dot path segments.
    const rawPath = value.startsWith('/') ? value : value.replace(/^https?:\/\/[^/]+/i, '');
    if (rawPath !== url.pathname) return null;
    return match[2]!;
  } catch {
    return null;
  }
}
type Parsed<D, I> =
  { ok: true; draft: D; input: I } | { ok: false; draft: D; errors: QuestionFieldError[] };
export function parseAskForm(
  data: FormData,
  taskId: string,
): Parsed<AskDraft, CreateTaskQuestionInput> {
  const draft = readAskDraft(data);
  const errors: QuestionFieldError[] = [];
  if (!fieldsAreClosed(data, ASK_FIELDS))
    errors.push({ field: 'question', message: 'Check the submitted fields.' });
  if (!validQuestionText(draft.question, 4000))
    errors.push({ field: 'question', message: 'Enter a question of up to 4000 characters.' });
  if (!validQuestionText(draft.blockedWork, 2000))
    errors.push({
      field: 'blockedWork',
      message: 'Enter the affected work, up to 2000 characters.',
    });
  if (!ID.test(draft.channelId)) errors.push({ field: 'channelId', message: 'Choose a channel.' });
  if (draft.contextUrl !== '' && !validQuestionUrl(draft.contextUrl))
    errors.push({ field: 'contextUrl', message: 'Enter a complete HTTP or HTTPS address.' });
  const expectedTaskRevision = revision(draft.expectedTaskRevision, 1);
  if (
    expectedTaskRevision === null ||
    !NONCE.test(draft.nonce) ||
    !validQuestionText(draft.expectedUsername, 128)
  )
    errors.push({ field: 'question', message: 'The submission reference is invalid.' });
  if (errors.length || expectedTaskRevision === null) return { ok: false, draft, errors };
  return {
    ok: true,
    draft,
    input: {
      taskId,
      expectedTaskRevision,
      channelId: draft.channelId,
      question: draft.question,
      blockedWork: draft.blockedWork,
      contextUrl: draft.contextUrl === '' ? null : draft.contextUrl,
      nonce: draft.nonce,
    },
  };
}
export function parseAnswerForm(
  data: FormData,
  slug: string,
  origin: string,
): Parsed<AnswerDraft, RecordTaskQuestionDecisionInput> {
  const draft = readAnswerDraft(data);
  const errors: QuestionFieldError[] = [];
  if (!fieldsAreClosed(data, ANSWER_FIELDS))
    errors.push({ field: 'answer', message: 'Check the submitted fields.' });
  if (!['WAIT', 'CONTINUE', 'STOP'].includes(draft.disposition))
    errors.push({ field: 'disposition', message: 'Choose a decision.' });
  if (!validQuestionText(draft.answer, 4000))
    errors.push({ field: 'answer', message: 'Enter an answer of up to 4000 characters.' });
  const citedProposalId =
    draft.poll === '' ? null : parseProjectPollReference(draft.poll, slug, origin);
  if (draft.poll !== '' && citedProposalId === null)
    errors.push({ field: 'poll', message: 'Use a poll link from this project.' });
  const expectedDecisionRevision = revision(draft.expectedDecisionRevision, 0);
  if (
    expectedDecisionRevision === null ||
    !NONCE.test(draft.nonce) ||
    !validQuestionText(draft.expectedUsername, 128)
  )
    errors.push({ field: 'answer', message: 'The submission reference is invalid.' });
  if (errors.length || expectedDecisionRevision === null) return { ok: false, draft, errors };
  return {
    ok: true,
    draft,
    input: {
      expectedDecisionRevision,
      disposition: draft.disposition as Disposition,
      answer: draft.answer,
      citedProposalId,
      nonce: draft.nonce,
    },
  };
}
