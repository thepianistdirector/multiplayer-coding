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
 * One worker judges a pull request at a time: it takes a short lease on the row
 * before reading the provider. A delivery that finds the lease taken records its
 * request (requestSeq, a counter, so clocks and same-millisecond arrivals never
 * matter) and returns; the holder runs one more pass when the counter moved past
 * the value it started from. Without this, concurrent deliveries each created
 * a check run (14 on one pull request in the first live run).
 *
 * The Gauntlet never merges, never runs code, and ignores pull requests that do
 * not name a quest.
 */
import {
  GAUNTLET_CHECK_NAME,
  GAUNTLET_SIZE_BUDGETS,
  DomainError,
  canonicalize,
  defaultGauntletSettings,
  evaluateGauntlet,
  gauntletBudget,
  normalizeGauntletSettings,
  parseQuestLink,
  providerCheckState,
  sizeBudgetNeedsReason,
  type GauntletCheck,
  type GauntletSettings,
  type GauntletStatus,
  type GauntletVerdict,
} from '@multiplayer/domain';
import { gateCheckExternalId, type GateWebhookTrigger, type PullRequestFacts, type PullRequestGatePort, type PullRequestRepositoryRef } from '@multiplayer/github';
import { createId, now } from './ids.js';
import type { ProjectRepositoryConnection } from './models.js';

export type GauntletPublishState = 'NONE' | 'PENDING' | 'PUBLISHED' | 'FAILED';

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
  /** True while only the project's quest rule brought this pull request in: it has never named a quest. */
  byRule: boolean;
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
  /** Counts requests to judge this pull request; every requestPull adds one. */
  requestSeq: number;
  /** The requestSeq the last stored verdict covers. Behind requestSeq means a request is still unanswered. */
  evaluatedSeq: number;
  evaluationError: string | null;
  checkRunId: string | null;
  checkRunSha: string | null;
  publishState: GauntletPublishState;
  publishError: string | null;
  publishedAt: number | null;
  /** A maintainer asked for a re-run as request number `rerunSeq` (a requestSeq value), and no new run answers it yet. */
  rerunSeq: number | null;
  /**
   * The requestSeq of the last re-run write sent to GitHub whose result is not recorded yet. If its
   * answer was lost and recovery adopts the run it created, only re-runs up to this one are answered.
   */
  rerunAttemptSeq: number | null;
  /** GitHub's latest run of ours when that re-run write was sent: only a different run can be its answer. */
  rerunAttemptBase: string | null;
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

/** Linked pull requests in the viewer's scope. Drafts are part of open.
 * Authors count distinct public GitHub handles, never local account IDs. */
export interface PullActivity {
  total: number;
  open: number;
  drafts: number;
  merged: number;
  closed: number;
  authors: number;
  /** Number of pulls with an unknown author. */
  unknownAuthors: number;
  /** Gauntlet passes on current open heads, including drafts. */
  openPassed: number;
  openBounced: number;
  reviewable: number;
  oldestPass: number | null;
  /** Pulls with an explicit current CI pass, independent of Gauntlet status. */
  ciPassed: number;
}

export interface QuestGauntletView {
  /** A manual reference is confirmed only against the saved quest and connected repository. */
  activity: PullActivity & { mergedReference: number | null };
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
  /** Published through review (PUBLISHED), not a legacy quest that never had one. Only these earn a record. */
  publishedReviewed: boolean;
  /** The quest's project is PUBLIC; GitHub readers never learn about private projects' quests. */
  projectPublic: boolean;
  open: boolean;
  /** A newer quest replaced this one. A quest closed by its own merge is not superseded. */
  superseded: boolean;
  settings: GauntletSettings | null;
  claim: { userId: string; holderName: string; holderProviderUserId: string | null } | null;
}

/**
 * One merged pull request that earned a quest its public record: GitHub showed this App's passing
 * check run on the merged commit before the merge. Append-only; never updated.
 */
export interface QuestRecordRow {
  id: string;
  userId: string;
  projectId: string;
  taskId: string;
  provider: 'github';
  providerRepositoryId: string;
  pullNumber: number;
  htmlUrl: string;
  mergedSha: string;
  mergedAt: number;
  recordedAt: number;
}

/** What a public profile shows for one record: only rows of public projects and published, current quests. */
export interface PublicQuestRecord {
  taskId: string;
  questTitle: string;
  projectSlug: string;
  projectName: string;
  pullNumber: number;
  htmlUrl: string;
  mergedAt: number;
  recordedAt: number;
}

/** A quest the person holds or held, for their own My quests page. */
/** An open pull request that passed the Gauntlet on its current head and waits for a maintainer. */
export interface ReviewQueueItem {
  projectSlug: string;
  projectName: string;
  taskId: string;
  questTitle: string;
  pullNumber: number;
  title: string;
  htmlUrl: string;
  authorLogin: string | null;
  changedLines: number | null;
  budget: number | null;
  passedAt: number;
  /** Current head only. No free text, file lists or check delivery errors. */
  evidence: Pick<GauntletPullView, 'headSha' | 'publishState'> & {
    checks: Pick<GauntletCheck, 'key' | 'status'>[];
  };
}

export interface ClaimedQuest {
  taskId: string;
  title: string;
  status: string;
  claimedAt: number;
  projectSlug: string;
  projectName: string;
}

/** Service-level storage the evaluation needs. Implemented by the file fixture and Postgres. */
/** Whether outside pull requests must name a quest, and whether this viewer may change that. */
export interface QuestRule {
  requireQuest: boolean;
  canChange: boolean;
}

export interface GauntletStore {
  connections(providerRepositoryId: string): Promise<ProjectRepositoryConnection[]>;
  /** The project among these that asks this GitHub author to name a quest, or null when none does. */
  questRequiredBy(projectIds: string[], authorProviderUserId: string): Promise<{ projectId: string; projectSlug: string } | null>;
  quest(taskId: string): Promise<GauntletQuestContext | null>;
  /** The one published quest of these public projects whose ID begins with this, or null when none or several do. */
  questIdStartingWith(start: string, projectIds: string[]): Promise<string | null>;
  findPull(providerRepositoryId: string, pullNumber: number): Promise<GauntletPullRecord | null>;
  findPullsByHead(providerRepositoryId: string, headSha: string): Promise<GauntletPullRecord[]>;
  /**
   * Stores an evaluation or publication result. Never lowers requestedAt or evaluatedSeq, never writes
   * requestSeq, and never touches the lease. With `holder`, writes only while that worker still holds
   * the row and returns false otherwise, so a worker that outlived its lease never overwrites its
   * successor. The re-run request is only cleared through `clearRerunUpTo` (a requestSeq), in the same
   * write that records the new check run, so a crash between the two never makes recovery write twice.
   */
  savePull(
    record: GauntletPullRecord,
    options?: { holder?: string; clearRerunUpTo?: number | null; questRecord?: QuestRecordRow | null },
  ): Promise<boolean>;
  /** The Tanduna user whose linked GitHub account has this numeric id, or null. */
  linkedUser(providerUserId: string): Promise<string | null>;
  /** The Record this pull request earned, or null. Rows are append-only, so what one says never changes. */
  questRecord(providerRepositoryId: string, pullNumber: number): Promise<QuestRecordRow | null>;
  /**
   * Records that a pull request needs judging. Inserts `stub` when there is no row; otherwise only
   * raises requestedAt to `at`, adds one to requestSeq and, for a re-run, sets rerunSeq to that new requestSeq.
   * With `pushedHeadSha` (the head a pull request event carried) the row's head moves to it, so a verdict
   * for an older commit stops counting as current even if GitHub cannot be read next. Nothing else is written.
   */
  requestPull(stub: GauntletPullRecord, at: number, rerun: boolean, pushedHeadSha?: string | null): Promise<void>;
  /**
   * A Tanduna re-run request, in one step: only on an existing open row whose last request is at or before
   * `notAfter`, raises requestedAt to `at`, adds one to requestSeq and sets rerunSeq to it. False when the row
   * is missing, closed or was requested more recently, so two simultaneous asks record one re-run.
   */
  requestRerun(providerRepositoryId: string, pullNumber: number, at: number, notAfter: number): Promise<boolean>;
  /** Takes the row's lease when it is free or expired and returns the row; null when another worker holds it. */
  acquirePull(providerRepositoryId: string, pullNumber: number, holder: string, at: number, leaseMs: number): Promise<GauntletPullRecord | null>;
  /**
   * Extends the lease when `holder` still holds it (expired or not, as long as nobody took it over).
   * False means another worker owns the row now: the caller must write nothing more.
   */
  renewPull(providerRepositoryId: string, pullNumber: number, holder: string, at: number, leaseMs: number): Promise<boolean>;
  /** Drops the lease if `holder` still holds it, and returns the row as it is now. */
  releasePull(providerRepositoryId: string, pullNumber: number, holder: string): Promise<GauntletPullRecord | null>;
  /** Forgets a pull request its holder read. False, keeping the row, when a newer request arrived since. */
  dropPull(record: GauntletPullRecord, holder: string): Promise<boolean>;
  /** Rows whose evaluation, publication or re-run did not finish and that no live lease holds, oldest first. */
  unfinishedPulls(limit: number, at: number): Promise<GauntletPullRecord[]>;
}

export interface GauntletOutcome {
  pullNumber: number;
  status: GauntletStatus | null;
  publishState: GauntletPublishState;
  /** Another worker held the pull request; it will run once more for this request. */
  deferred?: true;
}

/**
 * A crashed holder frees the row after this. A pass renews it right before its first write, and one
 * write (token plus check run, each capped by the client's 10 s timeout) fits well inside it.
 */
export const GAUNTLET_LEASE_MS = 60_000;
/** Passes one worker runs for one pull request before leaving newer requests to the next delivery. */
const MAX_PASSES = 3;

const CLOSED_TASK = new Set(['DONE', 'CANCELLED']);
const ERROR_MAX = 500;

export function isQuestOpen(task: { status: string; supersession?: unknown }): boolean {
  return !CLOSED_TASK.has(task.status) && !task.supersession;
}

export function toGauntletPullView(record: GauntletPullRecord): GauntletPullView {
  // A newer push can arrive before its evaluation. Only show evidence for this head.
  const current = record.status !== null && record.headSha === record.evaluatedSha;
  return {
    number: record.pullNumber,
    title: record.title,
    htmlUrl: record.htmlUrl,
    pullState: record.pullState,
    draft: record.draft,
    headSha: record.headSha,
    authorLogin: record.authorLogin,
    status: current ? record.status : null,
    checks: current ? structuredClone(record.checks) : [],
    changedLines: current ? record.changedLines : null,
    budget: current ? record.budget : null,
    evaluatedAt: current ? record.evaluatedAt : null,
    publishState: current ? record.publishState : 'NONE',
    updatedAt: record.updatedAt,
  };
}

export function questGauntletView(
  taskId: string,
  settings: GauntletSettings | null,
  canManage: boolean,
  pulls: readonly GauntletPullRecord[],
  activity: QuestGauntletView['activity'],
): QuestGauntletView {
  return {
    taskId,
    activity,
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
  if (!settings) throw new DomainError('INVALID_INPUT', 'Choose S, M or L, an optional line budget between 1 and 20000, and an optional one-line reason of up to 200 characters.');
  if (sizeBudgetNeedsReason(settings)) {
    throw new DomainError(
      'INVALID_INPUT',
      `A budget above the ${settings.sizeClass} size type (${GAUNTLET_SIZE_BUDGETS[settings.sizeClass]} lines) needs a one-line reason, for example "Large: migration plus UI".`,
    );
  }
  return settings;
}

function repositoryRef(connection: ProjectRepositoryConnection): PullRequestRepositoryRef {
  return { installationId: connection.installationId, fullName: connection.fullName, providerRepositoryId: connection.providerRepositoryId };
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, ERROR_MAX);
}

function stubRecord(connection: ProjectRepositoryConnection, pullNumber: number, headSha: string, at: number, byRule: boolean): GauntletPullRecord {
  return {
    id: createId('gpr'),
    provider: 'github',
    providerRepositoryId: connection.providerRepositoryId,
    pullNumber,
    projectId: connection.projectId,
    connectionId: connection.id,
    taskId: null,
    linkedTaskIds: [],
    byRule,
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
    requestSeq: 0,
    evaluatedSeq: 0,
    evaluationError: null,
    checkRunId: null,
    checkRunSha: null,
    publishState: 'NONE',
    publishError: null,
    publishedAt: null,
    rerunSeq: null,
    rerunAttemptSeq: null,
    rerunAttemptBase: null,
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
const STATUS_WORD: Record<GauntletCheck['status'], string> = { pass: 'pass', fail: 'FAIL', pending: 'waiting', skip: 'skipped', warn: 'warning' };

/** A Markdown code span that shows `text` literally: its delimiter is longer than any backtick run inside. */
function codeSpan(text: string): string {
  // A loop, not Math.max(...runs): text written by people can hold more backtick runs than a call takes arguments.
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** GitHub refuses a check run whose output summary is longer than this many characters. */
export const GITHUB_SUMMARY_LIMIT = 65_535;
/** Each detail (a path, a check name, a justification line) is cut to this length when the summary would not fit. */
const SHORT_DETAIL = 200;

/**
 * What a contributor does about a check that did not pass, chosen by its reason (TD-305). Fixes never repeat
 * names written by people.
 */
export function gauntletFix(
  check: GauntletCheck,
  verdict: Pick<GauntletVerdict, 'changedLines' | 'budget'>,
  questUrl: string | null,
  detailsShown = true,
  openQuestsUrl: string | null = null,
): string | null {
  const origin = questUrl ? new URL(questUrl).origin : null;
  const page = (path: string, label: string) => (origin ? `${label} (${origin}${path})` : `${label} (${path} on Tanduna)`);
  const quests = origin ? `${origin}/quests` : '/quests on Tanduna';
  const questPage = questUrl ? `the quest page, ${questUrl}` : 'the quest page on Tanduna';
  // The count leads the summary ("2 paths are…", "1 CI check fails."); details may be capped, so they are not counted.
  const count = Number(/^(\d+) /.exec(check.summary)?.[1] ?? check.details.length);
  const capped = count > MAX_SHOWN_DETAILS;
  const over = Math.max(0, verdict.changedLines - verdict.budget);
  switch (check.reason) {
    case 'no_quest':
      return `Push to the quest's branch, shown on its page (it looks like quest/1a2b3c4d, and a suffix such as quest/1a2b3c4d-fix-parser is fine), or add a "Quest: <quest link>" line to the description. Open quests: ${openQuestsUrl ?? quests}.`;
    case 'several_quests':
      return 'Keep exactly one quest ID across the branch name and every "Quest:" line in the description.';
    case 'unknown_quest':
      return `Check the quest ID below against the quest's page; only published quests of public projects count. Open quests: ${quests}.`;
    case 'other_repository':
      return "Open the pull request against the repository named in the quest's work brief. If the brief names none, ask a maintainer to connect the quest to this repository.";
    case 'quest_closed':
      return `This quest takes no more pull requests. Pick an open quest: ${quests}.`;
    case 'quest_unpublished':
      return 'Wait until a maintainer publishes the quest, then push again.';
    case 'no_claim':
      return `Claim the quest on ${questPage}, then push again.`;
    case 'claimer_not_linked':
      return `The claim holder links the GitHub account that opened this pull request in ${page('/me/settings', 'Profile settings')}, then pushes again; or opens a new pull request from the account they link.`;
    case 'claimed_by_other':
      return "Open the pull request from the claim holder's linked GitHub account, or ask the claim holder to release the claim so you can claim the quest yourself.";
    case 'fence_uncountable':
      return 'Split the pull request into smaller ones so every changed file can be checked.';
    case 'outside_fence':
      if (!detailsShown)
        return `Revert or move to another pull request every change outside the fence (${count === 1 ? '1 path' : `${count} paths`}; the pull request's Files tab shows them). The allowed paths are on ${questPage}.`;
      return capped
        ? `Revert or move to another pull request every change outside the fence: ${count} paths, the first ${MAX_SHOWN_DETAILS} listed below. The allowed paths are on ${questPage}.`
        : `Revert the changes to the ${count === 1 ? 'path' : `${count} paths`} listed below, or move that work to another pull request. The allowed paths are on ${questPage}.`;
    case 'size_uncountable':
      return 'Split the pull request into smaller ones so every changed file can be counted.';
    case 'over_budget':
      return `Not a bounce. To meet the budget, cut about ${over} lines; otherwise explain the size under a "## Size justification" heading in the description.`;
    case 'over_budget_explained':
      return `Not a bounce. To meet the budget, cut about ${over} lines; otherwise the reviewer reads your size justification.`;
    case 'ci_failed':
      if (!detailsShown) return `Fix the failing ${count === 1 ? 'check' : `${count} checks`} shown in the pull request's Checks tab and push; the Gauntlet runs again on every push.`;
      return `Fix the failing ${count === 1 ? 'check' : 'checks'} ${capped ? `(the first ${MAX_SHOWN_DETAILS} are listed below)` : 'listed below'} and push; the Gauntlet runs again on every push.`;
    case 'ci_needs_action':
      return 'A maintainer approves the run from the pull request page on GitHub, which GitHub asks for first-time contributors. If the check asks for something else, open it in the Checks tab. The Gauntlet runs again when the check finishes.';
    default:
      return null;
  }
}

/** The domain lists at most this many paths or check names, then "…and N more". */
const MAX_SHOWN_DETAILS = 10;
/** A check's summary is cut to this length when the output would not fit otherwise (a long holder name or reason). */
const SHORT_SUMMARY = 300;

/**
 * One line of literal text: names and reasons are written by people, so Markdown, entities and links in them
 * never render. Text with a link-like part goes in a code span, where GitHub neither links nor decodes.
 */
function literal(text: string): string {
  const line = text.replace(/\s+/g, ' ');
  if (/:\/\/|www\.|@/i.test(line)) return codeSpan(line);
  return line.replace(/[\\`*_[\]<>#|~!&]/g, (char) => `\\${char}`);
}

/** The check run text. Plain Markdown, no markup from the pull request itself. */
export function gauntletCheckOutput(verdict: GauntletVerdict, questUrl: string | null, openQuestsUrl: string | null = null): { title: string; summary: string; text: string } {
  const failed = verdict.checks.filter((check) => check.status === 'fail').length;
  const render = (detailLength: number | null) =>
    verdict.checks.map((check) => {
      const fix = gauntletFix(check, verdict, questUrl, detailLength !== 0, openQuestsUrl);
      const cut = (value: string, length: number) => (value.length > length ? `${value.slice(0, length)}…` : value);
      const shown = detailLength === null ? check.details : check.details.map((detail) => cut(detail, detailLength));
      const details = detailLength === 0 ? '' : shown.map((detail) => `  - ${codeSpan(detail)}`).join('\n');
      const summary = literal(detailLength === 0 ? cut(check.summary, SHORT_SUMMARY) : check.summary);
      return `- **${KEY_LABEL[check.key]}: ${STATUS_WORD[check.status]}.** ${summary}${fix ? ` **Fix:** ${fix}` : ''}${details ? `\n${details}` : ''}`;
    });
  const compose = (lines: string[]) => [
    verdict.status === 'BOUNCED' ? `${failed} of ${verdict.checks.length} checks failed. Fix them and push; the Gauntlet runs again on every push.` : verdict.status === 'PENDING' ? 'The quest contract holds. Waiting for this repository’s CI.' : 'The quest contract holds and CI is green. A maintainer reviews it next.',
    ...(verdict.changedLines > verdict.budget
      ? ['', 'Over the size budget does not bounce. The reviewer checks the "## Size justification" section of the description: is the size needed for the quest, or could it be trimmed or split?']
      : []),
    '',
    ...lines,
  ].join('\n');
  // Full details first; then each detail shortened; then the check lines alone with each summary cut, which always fit:
  // the fixes are fixed text plus the quest URL.
  let summary = compose(render(null));
  if (summary.length > GITHUB_SUMMARY_LIMIT) summary = compose(render(SHORT_DETAIL));
  if (summary.length > GITHUB_SUMMARY_LIMIT) summary = compose(render(0));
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

/** The caller's hold on the row: every write names the holder, and the lease is renewed before a provider write. */
export interface GauntletLease {
  holder: string;
  renew(): Promise<boolean>;
}

/**
 * Reads, judges, stores and publishes one pull request. Never throws for provider failures: they are
 * stored. Returns null, having written nothing, when the lease was lost while reading the provider, and
 * 'dropped' when the pull request is forgotten because nothing asks about it any more.
 */
export async function evaluateGauntletPull(
  store: GauntletStore,
  gate: PullRequestGatePort,
  connections: readonly ProjectRepositoryConnection[],
  record: GauntletPullRecord,
  appUrl: string,
  lease: GauntletLease,
): Promise<GauntletOutcome | 'dropped' | null> {
  const connection = connections.find((item) => item.id === record.connectionId) ?? connections[0]!;
  // The verdict covers every request made before this read began, and only those.
  const readAt = now();
  let facts: PullRequestFacts;
  try {
    facts = await gate.readPullRequest(repositoryRef(connection), record.pullNumber, GAUNTLET_CHECK_NAME);
  } catch (error) {
    const failed = { ...record, evaluationError: errorText(error), updatedAt: now() };
    if (!(await store.savePull(failed, { holder: lease.holder }))) return null;
    return { pullNumber: record.pullNumber, status: record.status, publishState: record.publishState };
  }
  // Every fact behind the verdict (state, files, CI) was read by now: a published run carries this time,
  // which the Record compares with the merge. A read that saw the merge never publishes.
  const factsAt = now();

  // A merge that earned its Record closed its quest. A later event about it is not judged against that closed
  // quest: the pass, its evidence and its check stay as stored, and only the request this read covers is answered.
  const recorded = facts.state === 'merged' ? await store.questRecord(record.providerRepositoryId, record.pullNumber) : null;
  if (recorded && (await recordedPassHolds(store, connections, record, facts, recorded, appUrl))) {
    const kept: GauntletPullRecord = {
      ...record,
      title: facts.title.slice(0, 300),
      htmlUrl: facts.htmlUrl,
      draft: facts.draft,
      // A late push event may have moved the stored head; the recorded commit is the one GitHub shows.
      headSha: facts.headSha,
      authorLogin: facts.author?.login ?? null,
      evaluatedSeq: record.requestSeq,
      evaluationError: null,
      updatedAt: now(),
    };
    if (!(await store.savePull(kept, { holder: lease.holder }))) return null;
    return { pullNumber: kept.pullNumber, status: kept.status, publishState: kept.publishState };
  }

  const named = parseQuestLink({ branch: facts.headRef, body: facts.body });
  // A short branch carries only the start of the ID. The lookup completes it only for a quest GitHub readers may see.
  const link =
    named.kind === 'linked' && named.short
      ? { ...named, taskId: (await store.questIdStartingWith(named.taskId, connections.map((item) => item.projectId))) ?? named.taskId }
      : named;
  const linkedTaskIds = link.kind === 'linked' ? [link.taskId] : link.kind === 'conflict' ? link.taskIds : [];
  const resolved = link.kind === 'linked' ? await store.quest(link.taskId) : null;
  // GitHub readers are anyone who can see the repository, so only a published quest of a public project connected to
  // this repository is ever confirmed; any other quest is reported as unknown, with no details link or budget.
  const known =
    resolved && resolved.published && resolved.projectPublic && connections.some((item) => item.projectId === resolved.projectId) ? resolved : null;
  // A quest of the connected project whose plan names another repository, or none, is not this repository's quest.
  const quest = known && connections.some((item) => item.id === known.repositoryId && item.projectId === known.projectId) ? known : null;
  const owner = quest ? (connections.find((item) => item.id === quest.repositoryId) ?? connection) : connection;
  const rerun = record.rerunSeq !== null;
  // Whether this project asks this author for a quest; only matters when the pull request names none.
  const rule = link.kind === 'none' ? await store.questRequiredBy([owner.projectId], facts.author?.providerUserId ?? '') : null;
  const byRule = record.byRule && link.kind === 'none';
  // Brought in by a rule that no longer asks: forgotten, not judged. An explicit re-run is still answered.
  if (byRule && !rule && !rerun) {
    if (await store.dropPull(record, lease.holder)) return 'dropped';
    // A newer request arrived while reading: the next pass answers it.
    return { pullNumber: record.pullNumber, status: record.status, publishState: record.publishState };
  }

  const verdict = evaluateGauntlet({
    link,
    quest: known
      ? { id: known.taskId, published: known.published, open: known.open, allowedPaths: known.allowedPaths, prohibitedPaths: known.prohibitedPaths, settings: known.settings }
      : null,
    sameRepository: quest !== null,
    claim: quest?.claim ? { holderProviderUserId: quest.claim.holderProviderUserId, holderName: quest.claim.holderName } : null,
    authorProviderUserId: facts.author?.providerUserId ?? '',
    body: facts.body,
    files: facts.files,
    filesTruncated: facts.filesTruncated,
    ciChecks: facts.checks.map((check) => ({ name: check.name, state: providerCheckState(check.status, check.conclusion) })),
  });

  const at = now();
  const stored = record.checkRunSha === facts.headSha ? record.checkRunId : null;
  const latest = facts.ownCheckRunId;
  // GitHub shows a newer run of ours than the stored one: a write whose answer was lost, a late write
  // from a worker that lost its lease, or a lost row. That run is what readers see, so it is the one kept right.
  const drifted = latest !== null && latest !== stored;
  // A re-run adopts a drifted run only when it is the uncertain answer to a re-run write we recorded
  // (its answer was lost); any other drift predates the request, which still gets its own new run.
  // A drift already visible when that write was sent is not its answer either (the write may have been refused).
  const lostRerunWrite = rerun && drifted && record.rerunAttemptSeq !== null && latest !== record.rerunAttemptBase;
  const existingCheckRunId = rerun ? (lostRerunWrite ? latest : null) : (latest ?? stored);
  // A re-run always writes: the maintainer asked GitHub for a new run and must see one.
  // The run's details link names the quest, so a pull request that now names another quest is a new write.
  // GitHub never reopens a completed run: when a verdict goes back to waiting (the CI started after a pass or a
  // bounce), only a new in-progress run shows it. Until then readers would keep seeing the old conclusion.
  const reopens = verdict.status === 'PENDING' && existingCheckRunId !== null && facts.ownCheckRun?.id === existingCheckRunId && facts.ownCheckRun.status === 'completed';
  // Nothing is published while a pull request is closed, so a row read then can carry the publication of an older
  // verdict or commit. A stored result is reused only if it was judged open and GitHub confirmed its check on this commit.
  const confirmedHere = record.publishState === 'PUBLISHED' && record.pullState === 'open' && record.checkRunSha === facts.headSha;
  const unchanged =
    !rerun && !drifted && !reopens && sameVerdict(record, verdict, facts.headSha) && record.taskId === (quest?.taskId ?? null) && confirmedHere;
  // The run this pass writes to; null writes a new run. Re-run bookkeeping follows the write actually made.
  const writeTarget = reopens ? null : existingCheckRunId;
  const createsRerun = rerun && writeTarget === null;
  const next: GauntletPullRecord = {
    ...record,
    projectId: owner.projectId,
    connectionId: owner.id,
    taskId: quest?.taskId ?? null,
    linkedTaskIds,
    byRule,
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
    evaluatedAt: readAt,
    // Requests recorded after the lease was taken are not covered; the holder or reconcile runs again.
    evaluatedSeq: record.requestSeq,
    evaluationError: null,
    // A closed pull request keeps its last published check; nothing new is written to GitHub.
    publishState: unchanged || facts.state !== 'open' ? record.publishState : 'PENDING',
    publishError: unchanged ? record.publishError : null,
    // Recorded before the provider write, so a crash or a lost answer still knows which re-run it served.
    rerunAttemptSeq: createsRerun ? record.requestSeq : record.rerunAttemptSeq,
    rerunAttemptBase: createsRerun ? latest : record.rerunAttemptBase,
    updatedAt: at,
  };
  // One Record per pull request: a recorded merge that is judged again earns nothing more.
  const questRecord = facts.state === 'merged' && !recorded ? await questRecordFor(store, connections, facts, appUrl, at) : null;
  // A worker that outlived its lease must not write over the one that took the row.
  if (!(await store.savePull(next, { holder: lease.holder, questRecord }))) return null;
  // Nothing is written to GitHub once a pull request is closed or merged, even for a row left PENDING.
  if (facts.state !== 'open' || next.publishState !== 'PENDING') {
    return { pullNumber: next.pullNumber, status: next.status, publishState: next.publishState };
  }
  const base = appUrl.replace(/\/$/, '');
  // Renewed right before the provider write, so only that bounded call runs outside a fresh lease.
  if (!(await lease.renew())) return null;
  // A new re-run run answers every re-run this pass knew of; an adopted one only the re-run it was written for.
  const clearRerunUpTo = !rerun ? null : createsRerun ? record.requestSeq : record.rerunAttemptSeq;
  return publishGauntletCheck(
    lease,
    store,
    gate,
    owner,
    next,
    writeTarget,
    quest ? `${base}/projects/${quest.projectSlug}/quests/${quest.taskId}` : null,
    // A pull request that names no quest is pointed at this project's open ones.
    rule ? `${base}/projects/${rule.projectSlug}#activity-title` : null,
    verdict,
    clearRerunUpTo,
    factsAt,
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The quest id in a details link this app wrote (`<app>/projects/<slug>/quests/<id>`, or `tasks/<id>` on older checks), or null. */
export function questIdFromDetailsUrl(detailsUrl: string | null, appUrl: string): string | null {
  if (!detailsUrl) return null;
  const base = escapeRegExp(appUrl.replace(/\/$/, ''));
  return new RegExp(`^${base}/projects/[^/?#]+/(?:quests|tasks)/(tsk_[a-z0-9]{6,64})$`).exec(detailsUrl)?.[1] ?? null;
}

/**
 * A merged pull request earns a record only from what GitHub shows: this App's latest run for it on the
 * merged commit, completed with success strictly before the merge, linking a published quest of the
 * project that owns this repository, opened by a person whose GitHub account is linked. A pass covers the
 * Claim check, so that person held the claim when the run was written. A tie with the merge earns nothing.
 */
async function questRecordFor(
  store: GauntletStore,
  connections: readonly ProjectRepositoryConnection[],
  facts: PullRequestFacts,
  appUrl: string,
  at: number,
): Promise<QuestRecordRow | null> {
  const run = facts.ownCheckRun;
  if (facts.mergedAt === null || !run || run.status !== 'completed' || run.conclusion !== 'success') return null;
  if (run.completedAt === null || !(run.completedAt < facts.mergedAt)) return null;
  const taskId = questIdFromDetailsUrl(run.detailsUrl, appUrl);
  if (!taskId) return null;
  const quest = await store.quest(taskId);
  if (!quest || !quest.publishedReviewed || !connections.some((item) => item.id === quest.repositoryId && item.projectId === quest.projectId)) return null;
  const providerUserId = facts.author?.providerUserId;
  if (!providerUserId) return null;
  const userId = await store.linkedUser(providerUserId);
  if (!userId) return null;
  return {
    id: createId('qrec'),
    userId,
    projectId: quest.projectId,
    taskId: quest.taskId,
    provider: 'github',
    providerRepositoryId: facts.providerRepositoryId,
    pullNumber: facts.number,
    htmlUrl: facts.htmlUrl,
    mergedSha: facts.headSha,
    mergedAt: facts.mergedAt,
    recordedAt: at,
  };
}

/**
 * Whether the stored pass of a merged pull request is still the one its Record was earned with (TL-A12).
 * Anchored on the Record and the stored row, never on the branch or description as they read now. The
 * repository, pull request, commit, merge time and author (GitHub account and the person it is linked to)
 * are the recorded ones; the stored check run is the run GitHub shows, confirmed on that commit, successful,
 * completed strictly before the merge and linking the recorded quest; and that quest is still published
 * through review, not superseded, in a public project, on the connection the verdict was stored under.
 * Anything else, including a pass whose publication answer was lost, is judged again as before.
 */
async function recordedPassHolds(
  store: GauntletStore,
  connections: readonly ProjectRepositoryConnection[],
  record: GauntletPullRecord,
  facts: PullRequestFacts,
  recorded: QuestRecordRow,
  appUrl: string,
): Promise<boolean> {
  const run = facts.ownCheckRun;
  const author = facts.author?.providerUserId;
  const storedPass =
    record.pullState === 'merged' && record.status === 'PASSED' && record.evaluatedSha === facts.headSha &&
    record.taskId === recorded.taskId && record.projectId === recorded.projectId &&
    record.publishState === 'PUBLISHED' && record.checkRunId !== null && record.checkRunSha === facts.headSha;
  const sameMerge =
    recorded.providerRepositoryId === facts.providerRepositoryId && recorded.pullNumber === facts.number &&
    recorded.mergedSha === facts.headSha && recorded.mergedAt === facts.mergedAt;
  if (!storedPass || !sameMerge || !author || author !== record.authorProviderUserId) return false;
  if (!run || run.id !== record.checkRunId || run.status !== 'completed' || run.conclusion !== 'success') return false;
  if (run.completedAt === null || !(run.completedAt < recorded.mergedAt)) return false;
  if (questIdFromDetailsUrl(run.detailsUrl, appUrl) !== recorded.taskId) return false;
  const quest = await store.quest(recorded.taskId);
  if (!quest || !quest.publishedReviewed || !quest.projectPublic || quest.superseded || quest.projectId !== recorded.projectId) return false;
  if (!connections.some((item) => item.visibility === 'PUBLIC' && item.id === record.connectionId && item.id === quest.repositoryId && item.projectId === quest.projectId)) return false;
  return (await store.linkedUser(author)) === recorded.userId;
}

/** Outcomes of a pass that wrote a check run now, as opposed to reporting an earlier publication. */
const WROTE_THIS_PASS = new WeakSet<GauntletOutcome>();

async function publishGauntletCheck(
  lease: GauntletLease,
  store: GauntletStore,
  gate: PullRequestGatePort,
  connection: ProjectRepositoryConnection,
  record: GauntletPullRecord,
  existingCheckRunId: string | null,
  questUrl: string | null,
  openQuestsUrl: string | null,
  verdict: GauntletVerdict,
  clearRerunUpTo: number | null,
  factsAt: number,
): Promise<GauntletOutcome | null> {
  const output = gauntletCheckOutput(verdict, questUrl, openQuestsUrl);
  try {
    const { checkRunId } = await gate.publishCheck(repositoryRef(connection), {
      name: GAUNTLET_CHECK_NAME,
      headSha: record.headSha,
      existingCheckRunId,
      status: verdict.status === 'PENDING' ? 'in_progress' : 'completed',
      conclusion: verdict.status === 'PENDING' ? null : verdict.status === 'PASSED' ? 'success' : 'failure',
      ...output,
      detailsUrl: questUrl ?? openQuestsUrl,
      externalId: gateCheckExternalId(record.providerRepositoryId, record.pullNumber),
      factsReadAt: factsAt,
    });
    const published: GauntletPullRecord = {
      ...record,
      checkRunId,
      checkRunSha: record.headSha,
      publishState: 'PUBLISHED',
      publishError: null,
      publishedAt: now(),
      rerunAttemptSeq: null,
      rerunAttemptBase: null,
      updatedAt: now(),
    };
    if (!(await store.savePull(published, { holder: lease.holder, clearRerunUpTo }))) return null;
    const outcome: GauntletOutcome = { pullNumber: record.pullNumber, status: record.status, publishState: 'PUBLISHED' };
    WROTE_THIS_PASS.add(outcome);
    return outcome;
  } catch (error) {
    if (!(await store.savePull({ ...record, publishState: 'FAILED', publishError: errorText(error), updatedAt: now() }, { holder: lease.holder }))) return null;
    return { pullNumber: record.pullNumber, status: record.status, publishState: 'FAILED' };
  }
}

type RequestedPull = Pick<GauntletOutcome, 'pullNumber' | 'status' | 'publishState'>;

/** Queue all targets before leaving the delivery transaction. No provider calls here. */
export async function queueGauntletTrigger(store: GauntletStore, trigger: GateWebhookTrigger): Promise<RequestedPull[]> {
  const connections = await store.connections(trigger.providerRepositoryId);
  if (connections.length === 0) return [];
  const targets = new Map<number, GauntletPullRecord | null>();
  for (const number of trigger.pullNumbers) targets.set(number, await store.findPull(trigger.providerRepositoryId, number));
  if (trigger.pullNumbers.length === 0 && trigger.headSha) {
    for (const record of await store.findPullsByHead(trigger.providerRepositoryId, trigger.headSha)) targets.set(record.pullNumber, record);
  }
  const requested: RequestedPull[] = [];
  for (const [number, existing] of targets) {
    let home = connections[0]!;
    let byRule = false;
    if (!existing) {
      // Only a pull request event can introduce a pull request: one that names a quest, or an open one from an
      // outsider where a project requires a quest.
      if (!trigger.link || !trigger.headSha) continue;
      if (parseQuestLink({ branch: trigger.link.headRef, body: trigger.link.body }).kind === 'none') {
        if (trigger.closed || trigger.link.insider) continue;
        const rule = await store.questRequiredBy(connections.map((item) => item.projectId), trigger.link.authorProviderUserId);
        const asking = connections.find((item) => item.projectId === rule?.projectId);
        if (!asking) continue;
        home = asking;
        byRule = true;
      }
    }
    const at = now();
    // Naming a quest ends "only the rule brought it in" as soon as GitHub says so, even if reading it then fails.
    const namesQuest = trigger.link !== null && parseQuestLink({ branch: trigger.link.headRef, body: trigger.link.body }).kind !== 'none';
    // Only a pull request event says where the head is; a check or a status names the commit it ran on.
    // Sent even when no row was found: another first delivery may insert before this one writes.
    const pushedHeadSha = trigger.link ? trigger.headSha : null;
    await store.requestPull(
      existing ? { ...existing, byRule: existing.byRule && !namesQuest } : stubRecord(home, number, trigger.headSha!, at, byRule),
      at,
      trigger.rerun,
      pushedHeadSha,
    );
    requested.push({ pullNumber: number, status: existing?.status ?? null, publishState: existing?.publishState ?? 'NONE' });
  }
  return requested;
}

/** The requests are durable before a lease is acquired or GitHub is contacted. */
export async function runRequestedPulls(
  store: GauntletStore,
  gate: PullRequestGatePort,
  repoId: string,
  requested: RequestedPull[],
  appUrl: string,
): Promise<GauntletOutcome[]> {
  const outcomes: GauntletOutcome[] = [];
  for (const pull of requested) {
    const outcome = await runPull(store, gate, repoId, pull.pullNumber, appUrl);
    if (outcome === 'dropped') continue;
    outcomes.push(outcome ?? { ...pull, deferred: true });
  }
  return outcomes;
}

/**
 * Judges one pull request under its lease. Returns null when another worker holds it: that worker sees
 * the request on the row and runs again. A request that arrives during a pass gets one more pass here.
 */
async function runPull(
  store: GauntletStore,
  gate: PullRequestGatePort,
  providerRepositoryId: string,
  pullNumber: number,
  appUrl: string,
): Promise<GauntletOutcome | 'dropped' | null> {
  const holder = createId('gls');
  let outcome: GauntletOutcome | null = null;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let wrote = false;
    const startedAt = now();
    const record = await store.acquirePull(providerRepositoryId, pullNumber, holder, startedAt, GAUNTLET_LEASE_MS);
    if (!record) return outcome;
    let after: GauntletPullRecord | null;
    try {
      const connections = await store.connections(providerRepositoryId);
      const lease = { holder, renew: () => store.renewPull(providerRepositoryId, pullNumber, holder, now(), GAUNTLET_LEASE_MS) };
      const result = connections.length > 0 ? await evaluateGauntletPull(store, gate, connections, record, appUrl, lease) : undefined;
      // Lost the row to another worker: it owns every later request now.
      if (result === null) return outcome;
      if (result === 'dropped') return result;
      if (result) {
        outcome = result;
        wrote = WROTE_THIS_PASS.has(result);
      }
    } finally {
      after = await store.releasePull(providerRepositoryId, pullNumber, holder);
    }
    const newerRequest = after !== null && after.requestSeq > record.requestSeq;
    // A re-run still pending after a pass that wrote a run (an adopted run answered only an earlier one)
    // gets its pass now; after a failed write or a failed read it waits for the next delivery.
    const newerRerun = after !== null && after.rerunSeq !== null && (after.rerunSeq !== record.rerunSeq || wrote);
    if (!newerRequest && !newerRerun) break;
  }
  return outcome;
}

/** A pull request takes one Tanduna re-run request per this interval, counted from its last request of any kind. */
export const GAUNTLET_RERUN_INTERVAL_MS = 60_000;

/**
 * A maintainer's re-run from Tanduna: the same request as GitHub's "Re-run" on our check run. The pull
 * request is read again from the provider, so the latest head and the quest as saved now are judged, and
 * the verdict goes to a new check run. The caller has already checked the maintainer and the quest.
 */
export async function rerunGauntletPull(
  store: GauntletStore,
  gate: PullRequestGatePort,
  providerRepositoryId: string,
  pullNumber: number,
  appUrl: string,
): Promise<GauntletOutcome> {
  const at = now();
  if (!(await store.requestRerun(providerRepositoryId, pullNumber, at, at - GAUNTLET_RERUN_INTERVAL_MS))) {
    // Refused in the store; read the row only to say why.
    const row = await store.findPull(providerRepositoryId, pullNumber);
    if (!row) throw new DomainError('NOT_FOUND', 'Pull request not found for this quest');
    if (row.pullState !== 'open') throw new DomainError('INVALID_STATE', 'Only an open pull request can be checked again.');
    const wait = Math.max(1, row.requestedAt + GAUNTLET_RERUN_INTERVAL_MS - at);
    const seconds = Math.ceil(wait / 1000);
    throw new DomainError('INVALID_STATE', `This pull request was checked moments ago. Re-run it again in ${seconds} second${seconds === 1 ? '' : 's'}.`, { retryAfterMs: wait });
  }
  const current = (await store.findPull(providerRepositoryId, pullNumber))!;
  const outcome = await runPull(store, gate, current.providerRepositoryId, current.pullNumber, appUrl);
  // A re-run is always judged, never dropped.
  return outcome && outcome !== 'dropped' ? outcome : { pullNumber: current.pullNumber, status: current.status, publishState: current.publishState, deferred: true };
}

/** Finishes evaluations, publications and re-runs a crash, an outage or a busy row left behind. */
export async function reconcileGauntlet(store: GauntletStore, gate: PullRequestGatePort, appUrl: string, limit = 25): Promise<GauntletOutcome[]> {
  const outcomes: GauntletOutcome[] = [];
  for (const record of await store.unfinishedPulls(limit, now())) {
    const outcome = await runPull(store, gate, record.providerRepositoryId, record.pullNumber, appUrl);
    if (outcome && outcome !== 'dropped') outcomes.push(outcome);
  }
  return outcomes;
}
