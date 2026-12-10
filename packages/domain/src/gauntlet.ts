/**
 * Gauntlet v0: the automatic pre-review gate between an agent's pull request and
 * a maintainer (docs/rethink/2026-12-06-tanduna-first-principles.md, section 4).
 *
 * Pure and provider-neutral: callers pass the pull request facts they read from
 * the source-control provider and the quest contract they read from storage. No
 * code is executed here; fence and size come from the changed-file list, CI from
 * the provider's own check results. The gate never merges and never judges whether
 * a solution is good: it only bounces work that breaks the quest contract.
 */

export const GAUNTLET_CHECK_NAME = 'Tanduna Gauntlet';

export const GAUNTLET_SIZE_CLASSES = ['S', 'M', 'L'] as const;
export type GauntletSizeClass = (typeof GAUNTLET_SIZE_CLASSES)[number];

/** Default changed-line budget per quest type. Lucas chose these on 2026-12-07; maintainers may override per quest. */
export const GAUNTLET_SIZE_BUDGETS: Readonly<Record<GauntletSizeClass, number>> = { S: 300, M: 600, L: 1200 };
export const GAUNTLET_DEFAULT_SIZE_CLASS: GauntletSizeClass = 'M';
export const GAUNTLET_MAX_OVERRIDE = 20_000;

export const GAUNTLET_REASON_MAX = 200;

export interface GauntletSettings {
  sizeClass: GauntletSizeClass;
  /** Maintainer override of the class budget, in changed lines; null uses the class default. */
  maxChangedLines: number | null;
  /**
   * Why the quest may be bigger than its size type, as accepted in plan review ("Large: migration
   * plus UI"). Required when the override raises the budget above the class (owner decision 2026-12-09).
   */
  budgetReason: string | null;
}

export function defaultGauntletSettings(): GauntletSettings {
  return { sizeClass: GAUNTLET_DEFAULT_SIZE_CLASS, maxChangedLines: null, budgetReason: null };
}

/** Validates untrusted settings input; returns null when it is not a valid settings object. */
export function normalizeGauntletSettings(value: unknown): GauntletSettings | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (!GAUNTLET_SIZE_CLASSES.includes(input.sizeClass as GauntletSizeClass)) return null;
  const max = input.maxChangedLines ?? null;
  if (max !== null && (!Number.isInteger(max) || (max as number) < 1 || (max as number) > GAUNTLET_MAX_OVERRIDE)) return null;
  const rawReason = input.budgetReason ?? null;
  if (rawReason !== null && typeof rawReason !== 'string') return null;
  const reason = rawReason === null ? '' : rawReason.trim();
  if (reason.length > GAUNTLET_REASON_MAX || /[\r\n]/.test(reason)) return null;
  return { sizeClass: input.sizeClass as GauntletSizeClass, maxChangedLines: max as number | null, budgetReason: reason === '' ? null : reason };
}

/** A budget above the size type was accepted for a reason; without one the override is refused. */
export function sizeBudgetNeedsReason(settings: GauntletSettings): boolean {
  return settings.maxChangedLines !== null && settings.maxChangedLines > GAUNTLET_SIZE_BUDGETS[settings.sizeClass] && settings.budgetReason === null;
}

/** The reason line shown wherever the budget is, only when the budget is raised above the size type. */
export function raisedBudgetReason(settings: GauntletSettings | null | undefined): string | null {
  if (!settings || settings.maxChangedLines === null || settings.maxChangedLines <= GAUNTLET_SIZE_BUDGETS[settings.sizeClass]) return null;
  return settings.budgetReason;
}

export function gauntletBudget(settings: GauntletSettings | null | undefined): number {
  const resolved = settings ?? defaultGauntletSettings();
  return resolved.maxChangedLines ?? GAUNTLET_SIZE_BUDGETS[resolved.sizeClass];
}

// Quest link ---------------------------------------------------------------

const TASK_ID = /tsk_[a-z0-9]{6,64}/;
/** How many characters after `tsk_` a short branch name carries. */
const SHORT_ID = 8;
// `quest/<quest ID>`, or the short `quest/<the characters after tsk_>`. Either may carry a suffix.
const BRANCH_LINK = new RegExp(`^quest/(?:(${TASK_ID.source})|([0-9a-f]{${SHORT_ID},32}))(?:[-/].*)?$`);
const BODY_LINK = new RegExp(`^\\s*(?:quest|task)\\s*:\\s*\\S*?(${TASK_ID.source})\\b`, 'gim');

export type QuestLink =
  /** `short`: only a short branch named it, so `taskId` is the start of an ID for the caller to look up. */
  | { kind: 'linked'; taskId: string; via: 'branch' | 'body' | 'both'; short?: true }
  | { kind: 'none' }
  | { kind: 'conflict'; taskIds: string[] };

/** The branch to open a quest's pull request from. */
export function questBranch(taskId: string): string {
  const hex = /^tsk_([0-9a-f]{32})$/.exec(taskId)?.[1];
  return `quest/${hex ? hex.slice(0, SHORT_ID) : taskId}`;
}

/**
 * A pull request names its quest with a branch `quest/<id>` or a body line
 * `Quest: <link or task id>` (`Task:` is accepted for briefs written before the
 * rename). Two different quests is a conflict, never a guess.
 */
export function parseQuestLink(input: { branch: string; body: string | null }): QuestLink {
  const [, full, short] = BRANCH_LINK.exec(input.branch.trim()) ?? [];
  const fromBody = new Set<string>();
  for (const match of (input.body ?? '').matchAll(BODY_LINK)) fromBody.add(match[1]!);
  // A short branch beside the full ID it starts is one quest, named twice.
  const inBody = short ? [...fromBody].find((id) => id.startsWith(`tsk_${short}`)) : undefined;
  const fromBranch = full ?? inBody ?? (short ? `tsk_${short}` : null);
  const all = new Set([...(fromBranch ? [fromBranch] : []), ...fromBody]);
  if (all.size === 0) return { kind: 'none' };
  if (all.size > 1) return { kind: 'conflict', taskIds: [...all].sort() };
  const [taskId] = [...all];
  const via = fromBranch && fromBody.size > 0 ? 'both' : fromBranch ? 'branch' : 'body';
  return { kind: 'linked', taskId: taskId!, via, ...(short && !inBody ? { short: true as const } : {}) };
}

// Fence --------------------------------------------------------------------

function globToRegExp(pattern: string): RegExp {
  let glob = pattern.trim().replace(/^\.\//, '').replace(/^\//, '');
  // `docs/` and a bare directory both mean "anything under it".
  if (glob.endsWith('/')) glob += '**';
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]!;
    if (char === '*') {
      if (glob[i + 1] === '*') {
        const slash = glob[i + 2] === '/';
        out += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else out += '[^/]*';
    } else if (char === '?') out += '[^/]';
    else out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const hasGlob = /[*?]/.test(glob);
  return new RegExp(hasGlob ? `^${out}$` : `^${out}(?:/.*)?$`);
}

export function pathMatchesAny(path: string, patterns: readonly string[]): boolean {
  const normalized = path.replace(/^\.\//, '').replace(/^\//, '');
  return patterns.some((pattern) => pattern.trim() !== '' && globToRegExp(pattern).test(normalized));
}

// Size ---------------------------------------------------------------------

const LOCKFILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'Cargo.lock',
  'poetry.lock',
  'uv.lock',
  'Pipfile.lock',
  'go.sum',
  'Gemfile.lock',
  'composer.lock',
  'flake.lock',
]);
const GENERATED = [/\.min\.(?:js|css)$/, /\.map$/, /(?:^|\/)__snapshots__\//, /\.snap$/];

/** Lockfiles and generated output do not count against the budget; they are still fenced. */
export function isExcludedFromSize(path: string): boolean {
  const base = path.split('/').pop() ?? path;
  return LOCKFILES.has(base) || GENERATED.some((pattern) => pattern.test(path));
}

const JUSTIFICATION_HEADING = /^ {0,3}#{2,3}[ \t]+size justification(?:[ \t]+#*)?[ \t]*$/i;
const ANY_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const JUSTIFICATION_LINES = 3;

/**
 * The contributor's `## Size justification` section of the pull request description (an ATX heading of
 * level 2 or 3, outside fenced code), up to the next heading outside fenced code, with HTML comments
 * (template placeholders) removed. Null when absent or empty. The Gauntlet reports it; it never judges it.
 */
export function parseSizeJustification(body: string | null | undefined): string | null {
  if (!body) return null;
  const lines = body.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n');
  let fence: string | null = null;
  let section: string[] | null = null;
  for (const line of lines) {
    const opener = FENCE.exec(line);
    // A backtick fence's info string has no backtick: ```code``` on one line is an inline span, not a fence.
    const marker = opener && !(opener[1]![0] === '`' && line.slice(opener[0].length).includes('`')) ? opener[1]! : null;
    if (fence === null && marker === null) {
      if (section === null) {
        if (JUSTIFICATION_HEADING.test(line)) section = [];
        continue;
      }
      if (ANY_HEADING.test(line)) break;
    } else if (fence === null) {
      fence = marker;
    } else if (marker !== null && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) {
      fence = null;
    }
    section?.push(line);
  }
  const text = section?.join('\n').trim() ?? '';
  return text === '' ? null : text;
}

function justificationDetails(text: string): string[] {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const shown = lines.slice(0, JUSTIFICATION_LINES).map((line) => (line.length > GAUNTLET_REASON_MAX ? `${line.slice(0, GAUNTLET_REASON_MAX)}…` : line));
  return lines.length > JUSTIFICATION_LINES ? [...shown, '…'] : shown;
}

// Verdict ------------------------------------------------------------------

export type GauntletCheckKey = 'link' | 'claim' | 'fence' | 'size' | 'ci';
/** `warn` informs the reviewer and never changes the overall status (only the size check uses it). */
export type GauntletCheckStatus = 'pass' | 'fail' | 'pending' | 'skip' | 'warn';
export type GauntletStatus = 'PASSED' | 'BOUNCED' | 'PENDING';
/** Why a check did not pass. Advice is chosen by this, never by reading the summary. */
export type GauntletReason =
  | 'no_quest'
  | 'several_quests'
  | 'unknown_quest'
  | 'other_repository'
  | 'quest_closed'
  | 'quest_unpublished'
  | 'no_claim'
  | 'claimer_not_linked'
  | 'claimed_by_other'
  | 'outside_fence'
  | 'fence_uncountable'
  | 'over_budget'
  | 'over_budget_explained'
  | 'size_uncountable'
  | 'ci_failed'
  | 'ci_needs_action';

export interface GauntletCheck {
  key: GauntletCheckKey;
  status: GauntletCheckStatus;
  /** One line a contributor can act on. */
  summary: string;
  /** Offending paths or check names, or the size justification's first lines, capped for display. */
  details: string[];
  /** Set when someone has something to do about it. Absent on verdicts stored before reasons existed. */
  reason?: GauntletReason;
}

export interface GauntletVerdict {
  status: GauntletStatus;
  checks: GauntletCheck[];
  changedLines: number;
  budget: number;
}

export interface GauntletFile {
  path: string;
  previousPath?: string | null;
  additions: number;
  deletions: number;
}

/** `action_required`: the run waits for a maintainer's approval, or for something its author must do. */
export type ProviderCheckState = 'pending' | 'success' | 'failure' | 'neutral' | 'action_required';
export interface ProviderCheck {
  name: string;
  state: ProviderCheckState;
}

export interface GauntletInput {
  link: QuestLink;
  /** The quest the link resolved to, or null when it does not exist, is not readable, or is not open. */
  quest: {
    id: string;
    published: boolean;
    open: boolean;
    allowedPaths: readonly string[];
    prohibitedPaths: readonly string[];
    settings: GauntletSettings | null;
  } | null;
  /** Whether the quest's plan names this pull request's repository (a quest with no repository never does). */
  sameRepository: boolean;
  claim: {
    /** Provider user id of the account holding the claim, or null when it has no linked provider account. */
    holderProviderUserId: string | null;
    holderName: string;
  } | null;
  authorProviderUserId: string;
  /** The pull request description, read only for the size justification. */
  body?: string | null;
  files: readonly GauntletFile[];
  /** The provider stopped listing files, so the fence and size cannot be checked in full. */
  filesTruncated?: boolean;
  /** Provider checks for the head commit, excluding the Gauntlet's own check. */
  ciChecks: readonly ProviderCheck[];
}

const MAX_DETAILS = 10;
const cap = (items: string[]) => (items.length > MAX_DETAILS ? [...items.slice(0, MAX_DETAILS), `…and ${items.length - MAX_DETAILS} more`] : items);

export function evaluateGauntlet(input: GauntletInput): GauntletVerdict {
  const checks: GauntletCheck[] = [];
  const budget = gauntletBudget(input.quest?.settings);
  const counted = input.files.filter((file) => !isExcludedFromSize(file.path));
  const changedLines = counted.reduce((sum, file) => sum + Math.max(0, file.additions) + Math.max(0, file.deletions), 0);

  // Link: everything else depends on knowing which contract applies.
  if (input.link.kind === 'none') {
    checks.push({ key: 'link', status: 'fail', reason: 'no_quest', summary: 'Name the quest: use its branch (like quest/1a2b3c4d) or add a "Quest: <link>" line in the description.', details: [] });
  } else if (input.link.kind === 'conflict') {
    checks.push({ key: 'link', status: 'fail', reason: 'several_quests', summary: 'The branch and description name different quests. Keep one.', details: input.link.taskIds });
  } else if (!input.quest) {
    checks.push({ key: 'link', status: 'fail', reason: 'unknown_quest', summary: 'The named quest does not exist or is not public.', details: [input.link.taskId] });
  } else if (!input.sameRepository) {
    checks.push({ key: 'link', status: 'fail', reason: 'other_repository', summary: 'This quest is not linked to this repository.', details: [] });
  } else if (!input.quest.published || !input.quest.open) {
    checks.push(
      input.quest.published
        ? { key: 'link', status: 'fail', reason: 'quest_closed', summary: 'The quest is closed.', details: [] }
        : { key: 'link', status: 'fail', reason: 'quest_unpublished', summary: 'The quest is not published yet.', details: [] },
    );
  } else {
    checks.push({ key: 'link', status: 'pass', summary: 'Linked to a published, open quest.', details: [] });
  }
  const contract = checks[0]!.status === 'pass' ? input.quest : null;

  // Claim: the author must be the person holding the claim, through their linked account.
  if (!contract) {
    checks.push({ key: 'claim', status: 'skip', summary: 'Needs a linked quest.', details: [] });
  } else if (!input.claim) {
    checks.push({ key: 'claim', status: 'fail', reason: 'no_claim', summary: 'Claim the quest on Tanduna before opening a pull request.', details: [] });
  } else if (input.claim.holderProviderUserId === null) {
    checks.push({ key: 'claim', status: 'fail', reason: 'claimer_not_linked', summary: `${input.claim.holderName} holds the claim but has not linked a GitHub account on Tanduna.`, details: [] });
  } else if (input.claim.holderProviderUserId !== input.authorProviderUserId) {
    checks.push({ key: 'claim', status: 'fail', reason: 'claimed_by_other', summary: `The quest is claimed by ${input.claim.holderName}, not by this pull request’s author.`, details: [] });
  } else {
    checks.push({ key: 'claim', status: 'pass', summary: 'The author holds the claim.', details: [] });
  }

  // Fence: every touched path (both sides of a rename) inside allowed, none prohibited.
  if (!contract) {
    checks.push({ key: 'fence', status: 'skip', summary: 'Needs a linked quest.', details: [] });
  } else {
    const touched = [...new Set(input.files.flatMap((file) => [file.path, ...(file.previousPath ? [file.previousPath] : [])]))];
    const outside = contract.allowedPaths.length === 0 ? [] : touched.filter((path) => !pathMatchesAny(path, contract.allowedPaths));
    const forbidden = touched.filter((path) => pathMatchesAny(path, contract.prohibitedPaths));
    const offending = [...new Set([...forbidden, ...outside])].sort();
    checks.push(
      offending.length > 0
        ? { key: 'fence', status: 'fail', reason: 'outside_fence', summary: `${offending.length} ${offending.length === 1 ? 'path is' : 'paths are'} outside the quest fence.`, details: cap(offending) }
        : input.filesTruncated
        ? // Paths past the provider's list were never seen, so they cannot be called inside the fence.
          { key: 'fence', status: 'fail', reason: 'fence_uncountable', summary: 'Too many files changed to check the fence in full.', details: [] }
        : { key: 'fence', status: 'pass', summary: 'Every change is inside the fence.', details: [] },
    );
  }

  // Size: changed lines against the budget. Over budget warns the reviewer and never bounces
  // (owner decision 2026-12-09): the contributor justifies the size in the description and the
  // reviewer decides whether it was needed. A truncated list already fails the fence.
  const excluded = input.files.length - counted.length;
  const note = excluded > 0 ? ` (${excluded} lockfile or generated ${excluded === 1 ? 'file' : 'files'} not counted)` : '';
  const reason = raisedBudgetReason(input.quest?.settings);
  const raised = reason ? ` Budget raised from ${input.quest!.settings!.sizeClass}: ${reason}.` : '';
  const justification = parseSizeJustification(input.body);
  const said = ` Size justification: ${justification ? 'present' : 'missing'}.`;
  const quoted = justification ? justificationDetails(justification) : [];
  checks.push(
    input.filesTruncated
      ? { key: 'size', status: 'warn', reason: 'size_uncountable', summary: `Too many files changed to count in full; the budget is ${budget} lines.${raised}${said}`, details: quoted }
      : changedLines > budget
      ? { key: 'size', status: 'warn', reason: justification ? 'over_budget_explained' : 'over_budget', summary: `${changedLines} changed lines; the budget is ${budget}${note}.${raised}${said}`, details: quoted }
      : { key: 'size', status: 'pass', summary: `${changedLines} of ${budget} changed lines${note}.${raised}`, details: [] },
  );

  // CI: the project's own checks decide; none reported is not a failure.
  const failing = input.ciChecks.filter((check) => check.state === 'failure').map((check) => check.name);
  const held = input.ciChecks.filter((check) => check.state === 'action_required').map((check) => check.name);
  const pending = input.ciChecks.filter((check) => check.state === 'pending').map((check) => check.name);
  if (failing.length > 0) checks.push({ key: 'ci', status: 'fail', reason: 'ci_failed', summary: `${failing.length} CI ${failing.length === 1 ? 'check fails' : 'checks fail'}.`, details: cap(failing.sort()) });
  else if (held.length > 0) checks.push({ key: 'ci', status: 'pending', reason: 'ci_needs_action', summary: `${held.length} CI ${held.length === 1 ? 'check waits' : 'checks wait'} for approval or an action on GitHub.`, details: cap(held.sort()) });
  else if (pending.length > 0) checks.push({ key: 'ci', status: 'pending', summary: `Waiting for ${pending.length} CI ${pending.length === 1 ? 'check' : 'checks'}.`, details: cap(pending.sort()) });
  else if (input.ciChecks.length === 0) checks.push({ key: 'ci', status: 'skip', summary: 'No CI checks reported for this commit.', details: [] });
  else checks.push({ key: 'ci', status: 'pass', summary: `${input.ciChecks.length} CI ${input.ciChecks.length === 1 ? 'check passes' : 'checks pass'}.`, details: [] });

  const status: GauntletStatus = checks.some((check) => check.status === 'fail')
    ? 'BOUNCED'
    : checks.some((check) => check.status === 'pending')
      ? 'PENDING'
      : 'PASSED';
  return { status, checks, changedLines, budget };
}

/** Maps a provider check-run or commit-status result to the Gauntlet's CI states. */
export function providerCheckState(status: string | null | undefined, conclusion: string | null | undefined): ProviderCheckState {
  // GitHub's status for a job held by a deployment protection rule: someone has to approve it.
  if (status === 'waiting') return 'action_required';
  if (status && status !== 'completed') return 'pending';
  switch (conclusion) {
    case 'success':
      return 'success';
    case 'neutral':
    case 'skipped':
      return 'neutral';
    case 'action_required':
      return 'action_required';
    case null:
    case undefined:
    case '':
      return 'pending';
    default:
      return 'failure';
  }
}
