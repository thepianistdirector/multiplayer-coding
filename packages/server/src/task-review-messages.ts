import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Project } from './models.js';
import type { TaskPublication } from './task-publication-types.js';
import type { TaskPublicationReviewFailure } from './task-publication-review.js';
import { publicationStore } from './task-publications.js';

export interface TaskReviewMessageQuery { limit?: number; cursor?: string }
export interface TaskReviewMessage {
  id: string;
  publicationId: string;
  attemptId: string | null;
  projectName: string;
  planTitle: string;
  status: 'CHANGES_REQUESTED' | 'FAILED';
  summary: string;
  findings: { taskId: string | null; severity: 'blocking' | 'advisory'; detail: string }[];
  findingCount: number;
  failureReason: TaskPublicationReviewFailure | null;
  fixture: boolean;
  /** The submitting maintainer's own agent recorded this verdict; Tanduna did not run it. */
  selfReview: boolean;
  timestamp: number;
  timestampLabel: 'Review started' | 'Submitted';
  submittedAt: number;
  targetUrl: string;
  nextStep: string;
}
export interface TaskReviewMessagePage { items: TaskReviewMessage[]; nextCursor: string | null }

const failureCopy: Record<TaskPublicationReviewFailure, string> = {
  configuration: 'The reviewer was not configured correctly.',
  input: 'The reviewer could not accept the saved review input.',
  lifecycle: 'The review attempt could not finish its lifecycle.',
  network: 'A connection problem interrupted the review.',
  provider: 'The reviewer returned an error.',
  timeout: 'The review timed out before returning a completed verdict.',
  cancelled: 'The review was cancelled before completion.',
  incomplete: 'The reviewer did not return a complete result.',
  declined: 'The reviewer declined the request.',
  invalid_output: 'The reviewer returned a result that could not be validated.',
  monthly_budget: 'This month\'s review budget is used up. Reviews resume next month.',
};

export function normalizeTaskReviewMessageQuery(query: TaskReviewMessageQuery = {}) {
  const limit = query.limit ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 25)
    throw new DomainError('INVALID_INPUT', 'Task review message limit must be between 1 and 25');
  let cursor: { createdAt: number; id: string } | null = null;
  if (query.cursor !== undefined) {
    try {
      if (query.cursor.length > 512) throw new Error();
      const [time, id, extra] = query.cursor.split(':');
      const createdAt = Number(time);
      if (!time || !id || extra !== undefined || !Number.isSafeInteger(createdAt) || createdAt < 0) throw new Error();
      const decoded = decodeURIComponent(id);
      if (!decoded || decoded.length > 160) throw new Error();
      cursor = { createdAt, id: decoded };
    } catch { throw new DomainError('INVALID_INPUT', 'Invalid task review message cursor'); }
  }
  return { limit, cursor };
}

export type TaskReviewMessageRecord = Pick<TaskPublication, 'id' | 'proposalId' | 'createdAt' | 'review' | 'reviewAttempt'> & { request: { requestId: string; snapshotHash: string; snapshot: { approval: { title: string } } } };

function previewText(value: string): string {
  const points = Array.from(value);
  return points.length > 800 ? `${points.slice(0, 800).join('')}…` : value;
}

export function taskReviewMessage(record: TaskReviewMessageRecord, project: Pick<Project, 'name' | 'slug'>): TaskReviewMessage | null {
  const review = record.review;
  if (review.status !== 'CHANGES_REQUESTED' && review.status !== 'FAILED') return null;
  if (review.requestId !== record.request.requestId || review.snapshotHash !== record.request.snapshotHash || review.scope !== 'TEXTUAL_PREPUBLICATION_REVIEW') return null;
  const startedAt = record.reviewAttempt?.startedAt;
  const hasStart = typeof startedAt === 'number' && Number.isSafeInteger(startedAt) && startedAt >= 0;
  const findings = review.status === 'CHANGES_REQUESTED' ? review.findings : [];
  return {
    id: `${record.id}:${record.reviewAttempt?.id ?? 'legacy'}`,
    publicationId: record.id,
    attemptId: record.reviewAttempt?.id ?? null,
    projectName: project.name,
    planTitle: record.request.snapshot.approval.title,
    status: review.status,
    summary: review.status === 'FAILED' ? failureCopy[review.reason] : previewText(review.summary),
    findings: findings.slice(0, 3).map(({ taskId, severity, detail }) => ({ taskId, severity, detail: previewText(detail) })),
    findingCount: findings.length,
    failureReason: review.status === 'FAILED' ? review.reason : null,
    fixture: review.status === 'CHANGES_REQUESTED' && review.evidence.kind === 'fixture',
    selfReview: review.status === 'CHANGES_REQUESTED' && review.evidence.kind === 'maintainer_agent',
    timestamp: hasStart ? startedAt : record.createdAt,
    timestampLabel: hasStart ? 'Review started' : 'Submitted',
    submittedAt: record.createdAt,
    targetUrl: `/p/${encodeURIComponent(project.slug)}/proposals/${encodeURIComponent(record.proposalId)}/tasks`,
    nextStep: review.status === 'CHANGES_REQUESTED'
      ? 'Open the saved review and prepare a corrected task plan. Submitted text stays unchanged.'
      : 'Open the saved review to inspect the failure and retry when ready. This is not a verdict on the task content.',
  };
}

export function taskReviewMessagePage(records: { record: TaskReviewMessageRecord; project: Pick<Project, 'name' | 'slug'> }[], limit: number): TaskReviewMessagePage {
  const page = records.slice(0, limit);
  const last = page.at(-1)?.record;
  return {
    items: page.flatMap(({ record, project }) => { const message = taskReviewMessage(record, project); return message ? [message] : []; }),
    nextCursor: records.length > limit && last ? `${last.createdAt}:${encodeURIComponent(last.id)}` : null,
  };
}

/** Current stored results, not delivered notifications or persistent unread state. */
export async function listTaskReviewMessages(app: MultiplayerApp, userId: string, query: TaskReviewMessageQuery = {}): Promise<TaskReviewMessagePage> {
  const { limit, cursor } = normalizeTaskReviewMessageQuery(query);
  const eligible = new Map<string, Project>();
  for (const project of app.db.projects) {
    if (project.visibility === 'PUBLIC' && (await app.capabilitiesFor(userId, project)).has('task.create')) eligible.set(project.id, project);
  }
  const records = publicationStore(app.db).taskPublications
    .filter((record) => record.createdBy === userId && eligible.has(record.projectId)
      && (record.review.status === 'CHANGES_REQUESTED' || record.review.status === 'FAILED') && record.status !== 'WITHDRAWN'
      && (!cursor || record.createdAt < cursor.createdAt || (record.createdAt === cursor.createdAt && record.id < cursor.id)))
    .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, limit + 1)
    .map((record) => ({ record, project: eligible.get(record.projectId)! }));
  return taskReviewMessagePage(records, limit);
}
