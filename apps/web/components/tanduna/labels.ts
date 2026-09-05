/**
 * Product language for statuses, roles and project facts.
 *
 * Pure functions only: these maps turn server enums into the words and tones the
 * interface uses everywhere, so the status hierarchy stays consistent across
 * discovery, home and workspace. Nothing here reads data or makes claims about
 * availability; it only labels what the contract returns.
 *
 * Project facts are kept apart on purpose: visibility decides whether anyone can
 * read a project, kind says what sort of work it is, and the declared license is
 * its own field. None of them tells you about a creator plan or about token
 * crowdfunding. Crowdfunding needs an open-source project with a public GitHub
 * repository, and current project reads carry no observed repository or license
 * evidence, so nothing here can call a project ready; every public project is
 * presented as in preparation.
 */

export type Tone = 'neutral' | 'muted' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export type ProjectFacts = { kind: string; visibility: string };

const VISIBILITY: Record<string, string> = {
  PUBLIC: 'Public',
  UNLISTED: 'Unlisted',
  PRIVATE: 'Private',
};

const KIND: Record<string, string> = {
  OPEN_SOURCE: 'Open source',
  COMMUNITY_JAM: 'Community jam',
  PRIVATE_COMMERCIAL: 'Commercial',
};

const ROLE: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MAINTAINER: 'Maintainer',
  REVIEWER: 'Reviewer',
  BUILDER: 'Builder',
  MEMBER: 'Member',
  OBSERVER: 'Observer',
  SPONSOR: 'Sponsor',
};

const ROLE_RANK: Record<string, number> = {
  OWNER: 0,
  ADMIN: 1,
  MAINTAINER: 2,
  REVIEWER: 3,
  BUILDER: 4,
  SPONSOR: 5,
  MEMBER: 6,
  OBSERVER: 7,
};

const STATUS_OVERRIDES: Record<string, string> = {
  DECIDED_APPROVED: 'Approved',
  DECIDED_REJECTED: 'Rejected',
  BLOCKED_PROVIDER_LIMIT: 'Blocked: provider limit',
  BLOCKED_POLICY: 'Blocked: policy',
  BLOCKED_INPUT: 'Blocked: input',
  UPDATE_REQUIRED: 'Update required',
  TIMED_OUT: 'Timed out',
  IN_REVIEW: 'In review',
  IN_PROGRESS: 'In progress',
};

const TASK_TONE: Record<string, Tone> = {
  BACKLOG: 'muted',
  READY: 'info',
  CLAIMED: 'accent',
  IN_PROGRESS: 'accent',
  BLOCKED: 'warning',
  IN_REVIEW: 'accent',
  DONE: 'success',
  CANCELLED: 'muted',
};

const RUN_TONE: Record<string, Tone> = {
  QUEUED: 'warning',
  LEASED: 'info',
  STARTING: 'info',
  RUNNING: 'info',
  PAUSED: 'warning',
  BLOCKED_PROVIDER_LIMIT: 'warning',
  BLOCKED_POLICY: 'warning',
  BLOCKED_INPUT: 'warning',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'muted',
  TIMED_OUT: 'danger',
  LOST: 'danger',
};

const SLOT_TONE: Record<string, Tone> = {
  QUEUED: 'warning',
  ACTIVE: 'info',
  PAUSED: 'warning',
  BLOCKED: 'warning',
  IN_REVIEW: 'accent',
  COMPLETED: 'success',
  CANCELLED: 'muted',
};

const PROPOSAL_TONE: Record<string, Tone> = {
  DRAFT: 'muted',
  DISCUSSION: 'info',
  VOTING: 'accent',
  DECIDED_APPROVED: 'success',
  DECIDED_REJECTED: 'danger',
  DEFERRED: 'warning',
  IMPLEMENTING: 'info',
  DELIVERED: 'success',
  SUPERSEDED: 'muted',
  CANCELLED: 'muted',
};

const RUNNER_TONE: Record<string, Tone> = {
  PAIRING: 'warning',
  ONLINE: 'success',
  BUSY: 'info',
  DEGRADED: 'warning',
  OFFLINE: 'muted',
  REVOKED: 'danger',
  UPDATE_REQUIRED: 'warning',
};

const TERMINAL_RUN = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'LOST']);
const CLOSED_TASK = new Set(['DONE', 'CANCELLED']);
const OPEN_PROPOSAL = new Set(['DISCUSSION', 'VOTING']);

export type StatusKind = 'task' | 'run' | 'slot' | 'proposal' | 'runner';

export function visibilityLabel(visibility: string): string {
  return VISIBILITY[visibility] ?? humanize(visibility);
}

export function kindLabel(kind: string): string {
  return KIND[kind] ?? humanize(kind);
}

export function roleLabel(role: string): string {
  return ROLE[role] ?? humanize(role);
}

export function roleRank(role: string): number {
  return ROLE_RANK[role] ?? 99;
}

export function isMaintainerRole(role: string): boolean {
  return roleRank(role) <= 2;
}

/**
 * Public visibility means anyone can read, join and discuss the project. It grants
 * no license, opens no token crowdfunding and says nothing about a creator plan.
 */
export function isPublicProject(project: Pick<ProjectFacts, 'visibility'>): boolean {
  return project.visibility === 'PUBLIC';
}

/** Earlier name kept for existing imports. Same visibility-only fact. */
export const isPublicCampaign = isPublicProject;

/**
 * Earlier presentation helper kept for existing imports. It now returns the plain
 * visibility word, because a public project is not thereby a campaign.
 */
export function campaignLabel(project: Pick<ProjectFacts, 'visibility'>): string {
  return visibilityLabel(project.visibility);
}

/**
 * What taking part means for a person, from visibility alone. Reading, joining,
 * discussion and voting in a public project are free. Unlisted and private
 * projects are reached through membership or an invitation. Creator publication
 * plans are a separate matter and are never inferred from a project.
 */
export function participationLabel(project: Pick<ProjectFacts, 'visibility'>): string {
  return isPublicProject(project) ? 'Free to join, discuss and vote' : 'Members and invited people';
}

/**
 * Token crowdfunding state shown for every public project. The rule is an
 * open-source project with a public GitHub repository, confirmed by maintainers.
 * Project reads expose neither an observed repository nor verified license facts,
 * so the state is the same for every record and is never derived from slug, kind,
 * declared license, link labels or a task's repository ID.
 */
export const CROWDFUNDING_STATE = 'In preparation';

/**
 * The requirement in two sentences, for creator, discovery, project and task
 * surfaces. A declared license may be shown beside it; the second sentence says
 * what is missing, confirmation, without erasing that declaration.
 */
export const CROWDFUNDING_REQUIREMENT =
  'Token crowdfunding needs an open-source license and a public GitHub repository, confirmed by the maintainers. Public repository and repository license confirmation are not recorded here yet.';

/** What the public repository fact reads as while project records do not carry one. */
export const REPOSITORY_NOT_RECORDED = 'Not recorded';

/** The declared SPDX identifier exactly as saved, or a plain statement that none was declared. */
export function licenseLabel(licenseSpdx: string | null | undefined): string {
  const declared = licenseSpdx?.trim();
  return declared ? declared : 'Not declared';
}

export function humanize(status: string): string {
  const override = STATUS_OVERRIDES[status];
  if (override) return override;
  const lower = status.toLowerCase().replace(/_/g, ' ');
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function statusTone(kind: StatusKind, status: string): Tone {
  const table =
    kind === 'task'
      ? TASK_TONE
      : kind === 'run'
        ? RUN_TONE
        : kind === 'slot'
          ? SLOT_TONE
          : kind === 'proposal'
            ? PROPOSAL_TONE
            : RUNNER_TONE;
  return table[status] ?? 'neutral';
}

export function isOpenTask(status: string): boolean {
  return !CLOSED_TASK.has(status);
}

export function isActiveRun(status: string): boolean {
  return !TERMINAL_RUN.has(status);
}

export function isOpenProposal(status: string): boolean {
  return OPEN_PROPOSAL.has(status);
}

const DATE = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

/** Server-rendered dates are formatted in UTC so output does not depend on the host clock zone. */
export function formatDate(ms: number): string {
  return DATE.format(new Date(ms));
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
