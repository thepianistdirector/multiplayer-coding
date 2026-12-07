/**
 * Gauntlet v0 orchestration, shared by the file fixture and Postgres.
 *
 * A pull request that names a quest is read from the provider, judged by the
 * pure verdict engine in @multiplayer/domain, stored, and reported back to the
 * provider as one check run. Order matters for durability and honesty:
 *
 *   1. the request is recorded before any remote call (reconcile picks it up if
 *      this process dies);
 *   2. the verdict is stored before it is published, with publishState PENDING;
 *   3. it is only PUBLISHED after the provider returns the check run.
 *
 * The Gauntlet never merges, never runs code, and ignores pull requests that do
 * not name a quest.
 */
import {
  GAUNTLET_CHECK_NAME,
  DomainError,
  canonicalize,
  defaultGauntletSettings,
  evaluateGauntlet,
  gauntletBudget,
  normalizeGauntletSettings,
  parseQuestLink,
  providerCheckState,
  type GauntletCheck,
  type GauntletSettings,
  type GauntletStatus,
  type GauntletVerdict,
} from '@multiplayer/domain';
import type { GateWebhookTrigger, PullRequestFacts, PullRequestGatePort, PullRequestRepositoryRef } from '@multiplayer/github';
import { createId, now } from './ids.js';
import type { ProjectRepositoryConnection } from './models.js';

export type GauntletPublishState = 'NONE' | 'PENDING' | 'PUBLISHED' | 'FAILED';

export interface QuestGauntletSettingsRecord {
  taskId: string;
  projectId: string;
  settings: GauntletSettings;
  updatedBy: string;
  updatedAt: number;
}

export interface GauntletPullRecord {
  id: string;
  provider: 'github';
  providerRepositoryId: string;
  pullNumber: number;
  projectId: string;
  connectionId: string;
  /** The quest this pull request is judged against, when it resolved inside this repository's project. */
  taskId: string | null;
  /** Every quest id the pull request named, for display when it did not resolve. */
  linkedTaskIds: string[];
  title: string;
  htmlUrl: string;
  pullState: 'open' | 'closed' | 'merged';
  draft: boolean;
  headSha: string;
  authorLogin: string | null;
  authorProviderUserId: string | null;
  status: GauntletStatus | null;
  checks: GauntletCheck[];
  changedLines: number | null;
  budget: number | null;
  evaluatedSha: string | null;
  requestedAt: number;
  evaluatedAt: number | null;
  evaluationError: string | null;
  checkRunId: string | null;
  checkRunSha: string | null;
  publishState: GauntletPublishState;
  publishError: string | null;
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

/** What a reader of the quest sees. Provider error text and internal ids stay server-side. */
export interface GauntletPullView {
  number: number;
  title: string;
  htmlUrl: string;
  pullState: 'open' | 'closed' | 'merged';
  draft: boolean;
  headSha: string;
  authorLogin: string | null;
  status: GauntletStatus | null;
  checks: GauntletCheck[];
  changedLines: number | null;
  budget: number | null;
  evaluatedAt: number | null;
  /** PUBLISHED only once the provider confirmed the check run for this head commit. */
  publishState: GauntletPublishState;
  updatedAt: number;
}

export interface QuestGauntletView {
  taskId: string;
  settings: GauntletSettings;
  isDefault: boolean;
  budget: number;
  canManage: boolean;
  pulls: GauntletPullView[];
}

export interface GauntletQuestContext {
  taskId: string;
  projectId: string;
  projectSlug: string;
  repositoryId: string | null;
  allowedPaths: readonly string[];
  prohibitedPaths: readonly string[];
  published: boolean;
  open: boolean;
  settings: GauntletSettings | null;
  claim: { userId: string; holderName: string; holderProviderUserId: string | null } | null;
}

/** Service-level storage the evaluation needs. Implemented by the file fixture and Postgres. */
export interface GauntletStore {
  connections(providerRepositoryId: string): Promise<ProjectRepositoryConnection[]>;
  quest(taskId: string): Promise<GauntletQuestContext | null>;
  findPull(providerRepositoryId: string, pullNumber: number): Promise<GauntletPullRecord | null>;
  findPullsByHead(providerRepositoryId: string, headSha: string): Promise<GauntletPullRecord[]>;
  savePull(record: GauntletPullRecord): Promise<void>;
  /** Rows whose evaluation or publication did not finish, oldest first. */
  unfinishedPulls(limit: number): Promise<GauntletPullRecord[]>;
}

export interface GauntletOutcome {
  pullNumber: number;
  status: GauntletStatus | null;
  publishState: GauntletPublishState;
}

const CLOSED_TASK = new Set(['DONE', 'CANCELLED']);
const ERROR_MAX = 500;

export function isQuestOpen(task: { status: string; supersession?: unknown }): boolean {
  return !CLOSED_TASK.has(task.status) && !task.supersession;
}

export function toGauntletPullView(record: GauntletPullRecord): GauntletPullView {
  return {
    number: record.pullNumber,
    title: record.title,
    htmlUrl: record.htmlUrl,
    pullState: record.pullState,
    draft: record.draft,
    headSha: record.headSha,
    authorLogin: record.authorLogin,
    status: record.status,
    checks: structuredClone(record.checks),
    changedLines: record.changedLines,
    budget: record.budget,
    evaluatedAt: record.evaluatedAt,
    publishState: record.publishState,
    updatedAt: record.updatedAt,
  };
}

export function questGauntletView(
  taskId: string,
  settings: GauntletSettings | null,
  canManage: boolean,
  pulls: readonly GauntletPullRecord[],
): QuestGauntletView {
  return {
    taskId,
    settings: settings ?? defaultGauntletSettings(),
    isDefault: settings === null,
    budget: gauntletBudget(settings),
    canManage,
    pulls: [...pulls]
      .sort((a, b) => Number(b.pullState === 'open') - Number(a.pullState === 'open') || b.updatedAt - a.updatedAt)
      .map(toGauntletPullView),
  };
}

/** Validates maintainer input; null clears the override back to the default class. */
export function requireGauntletSettings(value: unknown): GauntletSettings | null {
  if (value === null) return null;
  const settings = normalizeGauntletSettings(value);
  if (!settings) throw new DomainError('INVALID_INPUT', 'Choose S, M or L, and an optional line budget between 1 and 20000.');
  return settings;
}

function repositoryRef(connection: ProjectRepositoryConnection): PullRequestRepositoryRef {
  return { installationId: connection.installationId, fullName: connection.fullName, providerRepositoryId: connection.providerRepositoryId };
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, ERROR_MAX);
}

function stubRecord(connection: ProjectRepositoryConnection, pullNumber: number, headSha: string, at: number): GauntletPullRecord {
  return {
    id: createId('gpr'),
    provider: 'github',
    providerRepositoryId: connection.providerRepositoryId,
    pullNumber,
    projectId: connection.projectId,
    connectionId: connection.id,
    taskId: null,
    linkedTaskIds: [],
    title: '',
    htmlUrl: '',
    pullState: 'open',
    draft: false,
    headSha,
    authorLogin: null,
    authorProviderUserId: null,
    status: null,
    checks: [],
    changedLines: null,
    budget: null,
    evaluatedSha: null,
    requestedAt: at,
    evaluatedAt: null,
    evaluationError: null,
    checkRunId: null,
    checkRunSha: null,
    publishState: 'NONE',
    publishError: null,
    publishedAt: null,
    createdAt: at,
    updatedAt: at,
  };
}

const STATUS_TITLE: Record<GauntletStatus, string> = {
  PASSED: 'Passed: ready for maintainer review',
  BOUNCED: 'Bounced: this pull request breaks the quest contract',
  PENDING: 'Waiting for CI',
};
const KEY_LABEL: Record<GauntletCheck['key'], string> = { link: 'Quest link', claim: 'Claim', fence: 'Fence', size: 'Size', ci: 'CI' };
const STATUS_WORD: Record<GauntletCheck['status'], string> = { pass: 'pass', fail: 'FAIL', pending: 'waiting', skip: 'skipped' };

/** The check run text. Plain Markdown, no markup from the pull request itself. */
export function gauntletCheckOutput(verdict: GauntletVerdict, questUrl: string | null): { title: string; summary: string; text: string } {
  const failed = verdict.checks.filter((check) => check.status === 'fail').length;
  const lines = verdict.checks.map((check) => {
    const details = check.details.map((detail) => `  - \`${detail.replace(/`/g, "'")}\``).join('\n');
    return `- **${KEY_LABEL[check.key]}: ${STATUS_WORD[check.status]}.** ${check.summary}${details ? `\n${details}` : ''}`;
  });
  const summary = [
    verdict.status === 'BOUNCED' ? `${failed} of ${verdict.checks.length} checks failed. Fix them and push; the Gauntlet runs again on every push.` : verdict.status === 'PENDING' ? 'The quest contract holds. Waiting for this repository’s CI.' : 'The quest contract holds and CI is green. A maintainer reviews it next.',
    '',
    ...lines,
  ].join('\n');
  const text = [
    'The Gauntlet checks the quest contract only: link, claim, path fence, size and the repository’s own CI. It does not judge the solution, never runs code, and never merges.',
    questUrl ? `\nQuest: ${questUrl}` : '',
  ].join('');
  return { title: STATUS_TITLE[verdict.status], summary, text };
}

function sameVerdict(record: GauntletPullRecord, verdict: GauntletVerdict, headSha: string): boolean {
  return (
    record.evaluatedSha === headSha &&
    record.status === verdict.status &&
    record.changedLines === verdict.changedLines &&
    record.budget === verdict.budget &&
    // Postgres jsonb reorders object keys, so compare canonical forms.
    canonicalize(record.checks) === canonicalize(verdict.checks)
  );
}

/** Reads, judges, stores and publishes one pull request. Never throws for provider failures: they are stored. */
export async function evaluateGauntletPull(
  store: GauntletStore,
  gate: PullRequestGatePort,
  connections: readonly ProjectRepositoryConnection[],
  record: GauntletPullRecord,
  appUrl: string,
): Promise<GauntletOutcome> {
  const connection = connections.find((item) => item.id === record.connectionId) ?? connections[0]!;
  let facts: PullRequestFacts;
  try {
    facts = await gate.readPullRequest(repositoryRef(connection), record.pullNumber, GAUNTLET_CHECK_NAME);
  } catch (error) {
    const failed = { ...record, evaluationError: errorText(error), updatedAt: now() };
    await store.savePull(failed);
    return { pullNumber: record.pullNumber, status: record.status, publishState: record.publishState };
  }

  const link = parseQuestLink({ branch: facts.headRef, body: facts.body });
  const linkedTaskIds = link.kind === 'linked' ? [link.taskId] : link.kind === 'conflict' ? link.taskIds : [];
  const resolved = link.kind === 'linked' ? await store.quest(link.taskId) : null;
  // A quest from another repository's project is reported as unknown, never confirmed to exist.
  const quest = resolved && connections.some((item) => item.id === resolved.repositoryId && item.projectId === resolved.projectId) ? resolved : null;
  const owner = quest ? (connections.find((item) => item.id === quest.repositoryId) ?? connection) : connection;

  const verdict = evaluateGauntlet({
    link,
    quest: quest
      ? { id: quest.taskId, published: quest.published, open: quest.open, allowedPaths: quest.allowedPaths, prohibitedPaths: quest.prohibitedPaths, settings: quest.settings }
      : null,
    sameRepository: true,
    claim: quest?.claim ? { holderProviderUserId: quest.claim.holderProviderUserId, holderName: quest.claim.holderName } : null,
    authorProviderUserId: facts.author?.providerUserId ?? '',
    files: facts.files,
    filesTruncated: facts.filesTruncated,
    ciChecks: facts.checks.map((check) => ({ name: check.name, state: providerCheckState(check.status, check.conclusion) })),
  });

  const at = now();
  const unchanged = sameVerdict(record, verdict, facts.headSha) && record.publishState === 'PUBLISHED';
  const next: GauntletPullRecord = {
    ...record,
    projectId: owner.projectId,
    connectionId: owner.id,
    taskId: quest?.taskId ?? null,
    linkedTaskIds,
    title: facts.title.slice(0, 300),
    htmlUrl: facts.htmlUrl,
    pullState: facts.state,
    draft: facts.draft,
    headSha: facts.headSha,
    authorLogin: facts.author?.login ?? null,
    authorProviderUserId: facts.author?.providerUserId ?? null,
    status: verdict.status,
    checks: verdict.checks,
    changedLines: verdict.changedLines,
    budget: verdict.budget,
    evaluatedSha: facts.headSha,
    evaluatedAt: at,
    evaluationError: null,
    // A closed pull request keeps its last published check; nothing new is written to GitHub.
    publishState: unchanged || facts.state !== 'open' ? record.publishState : 'PENDING',
    publishError: unchanged ? record.publishError : null,
    updatedAt: at,
  };
  await store.savePull(next);
  if (next.publishState !== 'PENDING') return { pullNumber: next.pullNumber, status: next.status, publishState: next.publishState };
  return publishGauntletCheck(store, gate, owner, next, quest ? `${appUrl.replace(/\/$/, '')}/projects/${quest.projectSlug}/tasks/${quest.taskId}` : null, verdict);
}

async function publishGauntletCheck(
  store: GauntletStore,
  gate: PullRequestGatePort,
  connection: ProjectRepositoryConnection,
  record: GauntletPullRecord,
  questUrl: string | null,
  verdict: GauntletVerdict,
): Promise<GauntletOutcome> {
  const output = gauntletCheckOutput(verdict, questUrl);
  try {
    const { checkRunId } = await gate.publishCheck(repositoryRef(connection), {
      name: GAUNTLET_CHECK_NAME,
      headSha: record.headSha,
      existingCheckRunId: record.checkRunSha === record.headSha ? record.checkRunId : null,
      status: verdict.status === 'PENDING' ? 'in_progress' : 'completed',
      conclusion: verdict.status === 'PENDING' ? null : verdict.status === 'PASSED' ? 'success' : 'failure',
      ...output,
      detailsUrl: questUrl,
      externalId: record.id,
    });
    const published: GauntletPullRecord = { ...record, checkRunId, checkRunSha: record.headSha, publishState: 'PUBLISHED', publishError: null, publishedAt: now(), updatedAt: now() };
    await store.savePull(published);
    return { pullNumber: record.pullNumber, status: record.status, publishState: 'PUBLISHED' };
  } catch (error) {
    await store.savePull({ ...record, publishState: 'FAILED', publishError: errorText(error), updatedAt: now() });
    return { pullNumber: record.pullNumber, status: record.status, publishState: 'FAILED' };
  }
}

/** Runs the Gauntlet for the pull requests a verified, first-time webhook delivery names. */
export async function handleGauntletTrigger(
  store: GauntletStore,
  gate: PullRequestGatePort,
  trigger: GateWebhookTrigger,
  appUrl: string,
): Promise<GauntletOutcome[]> {
  const connections = await store.connections(trigger.providerRepositoryId);
  if (connections.length === 0) return [];
  const targets = new Map<number, GauntletPullRecord | null>();
  for (const number of trigger.pullNumbers) targets.set(number, await store.findPull(trigger.providerRepositoryId, number));
  if (trigger.pullNumbers.length === 0 && trigger.headSha) {
    for (const record of await store.findPullsByHead(trigger.providerRepositoryId, trigger.headSha)) targets.set(record.pullNumber, record);
  }
  const outcomes: GauntletOutcome[] = [];
  for (const [number, existing] of targets) {
    let record = existing;
    if (!record) {
      // Only a pull request event can introduce a pull request, and only when it names a quest.
      if (!trigger.link || !trigger.headSha) continue;
      if (parseQuestLink({ branch: trigger.link.headRef, body: trigger.link.body }).kind === 'none') continue;
      record = stubRecord(connections[0]!, number, trigger.headSha, now());
    } else {
      record = { ...record, requestedAt: now(), updatedAt: now() };
    }
    await store.savePull(record);
    outcomes.push(await evaluateGauntletPull(store, gate, connections, record, appUrl));
  }
  return outcomes;
}

/** Finishes evaluations and publications a crash or provider outage left behind. */
export async function reconcileGauntlet(store: GauntletStore, gate: PullRequestGatePort, appUrl: string, limit = 25): Promise<GauntletOutcome[]> {
  const outcomes: GauntletOutcome[] = [];
  for (const record of await store.unfinishedPulls(limit)) {
    const connections = await store.connections(record.providerRepositoryId);
    if (connections.length === 0) continue;
    outcomes.push(await evaluateGauntletPull(store, gate, connections, record, appUrl));
  }
  return outcomes;
}

export function isUnfinishedPull(record: GauntletPullRecord): boolean {
  if (record.pullState !== 'open') return false;
  return record.evaluatedAt === null || record.evaluatedAt < record.requestedAt || record.publishState === 'PENDING' || record.publishState === 'FAILED';
}
