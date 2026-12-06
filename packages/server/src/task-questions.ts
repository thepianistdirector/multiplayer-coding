import {
  DomainError,
  capabilitiesForProjectRole,
  capabilitiesForOrgRole,
} from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { publicationForProposal, publicationHasProviderPass } from './task-publications.js';
import { createId, now } from './ids.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

/** An explicit coordination answer, never task acceptance or execution permission. */
export type QuestionDisposition = 'WAIT' | 'CONTINUE' | 'STOP';
export interface CreateTaskQuestionInput {
  taskId: string;
  expectedTaskRevision: number;
  channelId: string;
  question: string;
  blockedWork: string;
  contextUrl: string | null;
  nonce: string;
}
export interface RecordTaskQuestionDecisionInput {
  expectedDecisionRevision: number;
  disposition: QuestionDisposition;
  answer: string;
  citedProposalId: string | null;
  nonce: string;
}
export interface QuestionCitation {
  proposalId: string;
  revision: number;
  status: 'DECIDED_APPROVED' | 'DECIDED_REJECTED';
  approvedOptionKey: string | null;
}
export interface TaskQuestion {
  id: string;
  projectId: string;
  taskRevisionId: string;
  createdBy: string;
  createdAt: number;
  input: CreateTaskQuestionInput;
}
export interface TaskQuestionDecision {
  id: string;
  questionId: string;
  projectId: string;
  sequence: number;
  recordedBy: string;
  recordedAt: number;
  input: RecordTaskQuestionDecisionInput;
  citation: QuestionCitation | null;
}
export interface TaskQuestionDecisionView {
  id: string;
  sequence: number;
  recordedBy: string;
  recordedAt: number;
  disposition: QuestionDisposition;
  answer: string;
  citation: QuestionCitation | null;
}
export interface TaskQuestionView {
  id: string;
  projectId: string;
  taskId: string;
  taskRevision: number;
  taskRevisionId: string;
  channelId: string;
  question: string;
  blockedWork: string;
  contextUrl: string | null;
  createdBy: string;
  createdAt: number;
  currentTaskRevision: number;
  currentTaskRevisionId: string;
  matchesCurrentTaskRevision: boolean;
  decisionRevision: number;
  latestDecision: TaskQuestionDecisionView | null;
}
export interface QuestionPageQuery {
  limit?: number;
  after?: string;
}
export interface QuestionPage<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
}
export function questionInvalid(message = 'Invalid question input'): never {
  throw new DomainError('INVALID_INPUT', message);
}
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    questionInvalid();
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0') || [...value].length > max)
    questionInvalid();
  // PostgreSQL JSON text requires Unicode scalar values; reject rather than replace bytes.
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) questionInvalid();
    } else if (unit >= 0xdc00 && unit <= 0xdfff) questionInvalid();
  }
  return value;
}
function integer(value: unknown, min: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < min) questionInvalid();
  return value as number;
}
export function parseCreateTaskQuestion(value: unknown): CreateTaskQuestionInput {
  const x = object(value, [
    'taskId',
    'expectedTaskRevision',
    'channelId',
    'question',
    'blockedWork',
    'contextUrl',
    'nonce',
  ]);
  const contextUrl = x.contextUrl == null ? null : text(x.contextUrl, 2048);
  if (contextUrl !== null) {
    try {
      const url = new URL(contextUrl);
      if (
        !/^https?:\/\/[^/@?#]+(?:[/?#]|$)/i.test(contextUrl) ||
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        /[\s\\]/u.test(contextUrl) ||
        [...contextUrl].some((c) => c.charCodeAt(0) < 32)
      )
        questionInvalid();
    } catch {
      questionInvalid('Invalid context URL');
    }
  }
  return {
    taskId: text(x.taskId, 300),
    expectedTaskRevision: integer(x.expectedTaskRevision, 1),
    channelId: text(x.channelId, 300),
    question: text(x.question, 4000),
    blockedWork: text(x.blockedWork, 2000),
    contextUrl,
    nonce: text(x.nonce, 300),
  };
}
export function parseRecordTaskQuestionDecision(value: unknown): RecordTaskQuestionDecisionInput {
  const x = object(value, [
    'expectedDecisionRevision',
    'disposition',
    'answer',
    'citedProposalId',
    'nonce',
  ]);
  if (typeof x.disposition !== 'string' || !['WAIT', 'CONTINUE', 'STOP'].includes(x.disposition))
    questionInvalid();
  return {
    expectedDecisionRevision: integer(x.expectedDecisionRevision, 0),
    disposition: x.disposition as QuestionDisposition,
    answer: text(x.answer, 4000),
    citedProposalId: x.citedProposalId == null ? null : text(x.citedProposalId, 300),
    nonce: text(x.nonce, 300),
  };
}
export function questionPageQuery(scope: string, query: QuestionPageQuery = {}) {
  const x = object(query, ['limit', 'after']);
  const limit = x.limit === undefined ? 25 : integer(x.limit, 1);
  if (limit > 100) questionInvalid();
  let anchor: { time: number; id: string } | null = null;
  if (x.after !== undefined) {
    try {
      if (typeof x.after !== 'string' || x.after.length > 2048) questionInvalid();
      const [v, s, n, t, id, extra] = x.after.split(':');
      if (
        v !== 'q1' ||
        decodeURIComponent(s!) !== scope ||
        Number(n) !== limit ||
        extra !== undefined
      )
        questionInvalid();
      anchor = { time: integer(Number(t), 0), id: text(decodeURIComponent(id!), 300) };
      if (scope.startsWith('decisions/') && anchor.time > 2147483647) questionInvalid();
      if (questionCursor(scope, limit, anchor.time, anchor.id) !== x.after) questionInvalid();
    } catch {
      questionInvalid('Invalid question cursor');
    }
  }
  return { limit, anchor };
}
export function questionCursor(scope: string, limit: number, time: number, id: string) {
  return `q1:${encodeURIComponent(scope)}:${limit}:${time}:${encodeURIComponent(id)}`;
}
export function questionView(
  q: TaskQuestion,
  current: number,
  latest: TaskQuestionDecisionView | null,
  currentRevisionId: string,
): TaskQuestionView {
  return {
    id: q.id,
    projectId: q.projectId,
    taskId: q.input.taskId,
    taskRevision: q.input.expectedTaskRevision,
    taskRevisionId: q.taskRevisionId,
    channelId: q.input.channelId,
    question: q.input.question,
    blockedWork: q.input.blockedWork,
    contextUrl: q.input.contextUrl,
    createdBy: q.createdBy,
    createdAt: q.createdAt,
    currentTaskRevision: current,
    currentTaskRevisionId: currentRevisionId,
    matchesCurrentTaskRevision:
      current === q.input.expectedTaskRevision && currentRevisionId === q.taskRevisionId,
    decisionRevision: latest?.sequence ?? 0,
    latestDecision: latest,
  };
}
export function sameQuestionInput(a: object, b: object) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function missing(): never {
  throw new DomainError('NOT_FOUND', 'Question not found');
}
/** Synchronous final scope check inside the staged-write queue; no cached actor authority. */
function scope(
  app: MultiplayerApp,
  slug: string,
  taskId: string,
  channelId: string,
  actor: string | null,
) {
  const p = app.db.projects.find((p) => p.slug === slug);
  if (!p) missing();
  const member = app.db.projectMembers.find((m) => m.projectId === p.id && m.userId === actor);
  if ((p.visibility !== 'PUBLIC' || p.status === 'DRAFT') && !member) missing();
  const task = app.db.tasks.find((t) => t.id === taskId && t.projectId === p.id);
  if (!task || !app.db.channels.some((c) => c.id === channelId && c.projectId === p.id)) missing();
  const org = app.db.organizationMembers.find(
    (m) => m.organizationId === p.organizationId && m.userId === actor,
  );
  const caps = new Set([
    ...(member ? capabilitiesForProjectRole(member.role) : []),
    ...(org ? capabilitiesForOrgRole(org.role) : []),
  ]);
  const entry = app.db.taskPublicationEntries.find((e) => e.taskId === taskId);
  if (
    !['LEGACY_UNREVIEWED', 'PUBLISHED'].includes(entry?.state ?? 'LEGACY_UNREVIEWED') &&
    !caps.has('task.create')
  )
    missing();
  return { p, task, caps };
}
function find(app: MultiplayerApp, slug: string, id: string, actor: string | null) {
  const q = app.db.taskQuestions.find((q) => q.id === id);
  if (!q) missing();
  const s = scope(app, slug, q.input.taskId, q.input.channelId, actor);
  if (q.projectId !== s.p.id) missing();
  return { q, ...s };
}
function decisionView(
  app: MultiplayerApp,
  d: TaskQuestionDecision,
  actor: string | null,
): TaskQuestionDecisionView {
  let citation = d.citation;
  if (citation) {
    const q = app.db.taskQuestions.find((q) => q.id === d.questionId)!;
    const p = app.db.projects.find((p) => p.id === q.projectId)!;
    const { caps } = scope(app, p.slug, q.input.taskId, q.input.channelId, actor);
    if (
      !app.db.proposals.some((p) => p.id === citation!.proposalId && p.projectId === q.projectId) ||
      (!caps.has('task.create') &&
        Boolean(
          publicationForProposal(app.db, citation!.proposalId) &&
          !publicationHasProviderPass(publicationForProposal(app.db, citation!.proposalId)!),
        ))
    )
      citation = null;
  }
  return {
    id: d.id,
    sequence: d.sequence,
    recordedBy: d.recordedBy,
    recordedAt: d.recordedAt,
    disposition: d.input.disposition,
    answer: d.input.answer,
    citation: structuredClone(citation),
  };
}
export async function getTaskQuestion(
  app: MultiplayerApp,
  slug: string,
  id: string,
  actor: string | null,
) {
  const { q, task } = find(app, slug, id, actor);
  const last = app.db.taskQuestionDecisions
    .filter((d) => d.questionId === id)
    .sort((a, b) => b.sequence - a.sequence)[0];
  return questionView(
    q,
    task.revision,
    last ? decisionView(app, last, actor) : null,
    task.revisionId,
  );
}
export async function createTaskQuestion(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  value: CreateTaskQuestionInput,
) {
  const input = parseCreateTaskQuestion(value);
  return withTaskPublicationWrite(app, async () => {
    const { p, task, caps } = scope(app, slug, input.taskId, input.channelId, actor);
    if (!caps.has('channel.write')) throw new DomainError('FORBIDDEN', 'Missing capability');
    const old = app.db.taskQuestions.find(
      (q) => q.projectId === p.id && q.createdBy === actor && q.input.nonce === input.nonce,
    );
    if (old) {
      if (!sameQuestionInput(old.input, input))
        throw new DomainError('CONFLICT', 'Question nonce already used');
      return getTaskQuestion(app, slug, old.id, actor);
    }
    if (task.revision !== input.expectedTaskRevision)
      throw new DomainError('CONFLICT', 'Task revision changed');
    const q: TaskQuestion = {
      id: createId('qst'),
      projectId: p.id,
      taskRevisionId: task.revisionId,
      createdBy: actor,
      createdAt: now(),
      input,
    };
    const staged = { ...app.db, taskQuestions: [...app.db.taskQuestions, q] };
    await taskPublicationPersistence(app)(staged, () => {
      app.db.taskQuestions = staged.taskQuestions;
    });
    return getTaskQuestion(app, slug, q.id, actor);
  });
}
export async function recordTaskQuestionDecision(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  id: string,
  value: RecordTaskQuestionDecisionInput,
) {
  const input = parseRecordTaskQuestionDecision(value);
  return withTaskPublicationWrite(app, async () => {
    const { q, caps } = find(app, slug, id, actor);
    if (!caps.has('proposal.decide')) throw new DomainError('FORBIDDEN', 'Missing capability');
    const previous = app.db.taskQuestionDecisions.filter((d) => d.questionId === id);
    const replay = previous.find((d) => d.recordedBy === actor && d.input.nonce === input.nonce);
    if (replay) {
      if (!sameQuestionInput(replay.input, input))
        throw new DomainError('CONFLICT', 'Decision nonce already used');
      return {
        recorded: decisionView(app, replay, actor),
        question: await getTaskQuestion(app, slug, id, actor),
      };
    }
    if (input.expectedDecisionRevision !== previous.length)
      throw new DomainError('CONFLICT', 'Decision revision changed');
    let citation: QuestionCitation | null = null;
    if (input.citedProposalId) {
      const p = app.db.proposals.find(
        (p) => p.id === input.citedProposalId && p.projectId === q.projectId,
      );
      if (!p) missing();
      if (p.status !== 'DECIDED_APPROVED' && p.status !== 'DECIDED_REJECTED')
        throw new DomainError('INVALID_STATE', 'Cite a decided poll');
      citation = {
        proposalId: p.id,
        revision: p.revision,
        status: p.status,
        approvedOptionKey: p.approvedOptionKey ?? null,
      };
    }
    const d: TaskQuestionDecision = {
      id: createId('qdc'),
      questionId: id,
      projectId: q.projectId,
      sequence: previous.length + 1,
      recordedBy: actor,
      recordedAt: now(),
      input,
      citation,
    };
    const staged = { ...app.db, taskQuestionDecisions: [...app.db.taskQuestionDecisions, d] };
    await taskPublicationPersistence(app)(staged, () => {
      app.db.taskQuestionDecisions = staged.taskQuestionDecisions;
    });
    return {
      recorded: decisionView(app, d, actor),
      question: await getTaskQuestion(app, slug, id, actor),
    };
  });
}
function page<T extends { id: string }>(
  rows: T[],
  scopeKey: string,
  query: QuestionPageQuery,
  time: (r: T) => number,
): QuestionPage<T> {
  const { limit, anchor } = questionPageQuery(scopeKey, query);
  rows.sort((a, b) => time(a) - time(b) || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)));
  if (anchor && !rows.some((r) => r.id === anchor.id && time(r) === anchor.time))
    questionInvalid('Invalid question cursor');
  const eligible = rows.filter(
    (r) =>
      !anchor ||
      time(r) > anchor.time ||
      (time(r) === anchor.time && Buffer.compare(Buffer.from(r.id), Buffer.from(anchor.id)) > 0),
  );
  const items = eligible.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    hasMore: eligible.length > limit,
    nextCursor: last ? questionCursor(scopeKey, limit, time(last), last.id) : null,
  };
}
export async function listTaskQuestions(
  app: MultiplayerApp,
  slug: string,
  taskId: string,
  actor: string | null,
  query: QuestionPageQuery = {},
) {
  await app.getScopedTask(slug, taskId, actor);
  const rows = app.db.taskQuestions
    .filter((q) => q.input.taskId === taskId)
    .filter((q) => {
      try {
        find(app, slug, q.id, actor);
        return true;
      } catch {
        return false;
      }
    });
  const p = page(rows, `questions/${slug}/${taskId}`, query, (q) => q.createdAt);
  return {
    ...p,
    items: await Promise.all(p.items.map((q) => getTaskQuestion(app, slug, q.id, actor))),
  };
}
export async function listTaskQuestionDecisions(
  app: MultiplayerApp,
  slug: string,
  id: string,
  actor: string | null,
  query: QuestionPageQuery = {},
) {
  find(app, slug, id, actor);
  const p = page(
    app.db.taskQuestionDecisions.filter((d) => d.questionId === id),
    `decisions/${slug}/${id}`,
    query,
    (d) => d.sequence,
  );
  return { ...p, items: p.items.map((d) => decisionView(app, d, actor)) };
}
