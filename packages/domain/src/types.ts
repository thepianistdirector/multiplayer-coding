export const PROJECT_VISIBILITIES = ['PUBLIC', 'UNLISTED', 'PRIVATE'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const PROJECT_KINDS = ['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_ROLES = [
  'OWNER',
  'ADMIN',
  'MAINTAINER',
  'REVIEWER',
  'BUILDER',
  'MEMBER',
  'OBSERVER',
  'SPONSOR',
] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const ORG_ROLES = [
  'ORG_OWNER',
  'ORG_ADMIN',
  'ORG_BILLING_ADMIN',
  'ORG_MEMBER',
  'ORG_GUEST',
] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const CAPABILITIES = [
  'project.view',
  'project.configure',
  'project.invite',
  'project.manage_roles',
  'channel.read',
  'channel.write',
  'proposal.create',
  'proposal.open_vote',
  'proposal.decide',
  'task.create',
  'task.assign',
  'task.accept_pledge',
  'runner.register_personal',
  'runner.register_project',
  'run.start',
  'run.cancel',
  'repo.connect',
  'pr.review',
  'release.publish',
  'treasury.view',
  'treasury.manage',
  'billing.manage',
  'plan.apply',
  'jam.host',
  'audit.view',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const PROPOSAL_STATUSES = [
  'DRAFT',
  'DISCUSSION',
  'VOTING',
  'DECIDED_APPROVED',
  'DECIDED_REJECTED',
  'DEFERRED',
  'IMPLEMENTING',
  'DELIVERED',
  'SUPERSEDED',
  'CANCELLED',
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const TASK_STATUSES = [
  'BACKLOG',
  'READY',
  'CLAIMED',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'DONE',
  'CANCELLED',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const BUILD_SLOT_STATUSES = [
  'QUEUED',
  'ACTIVE',
  'PAUSED',
  'BLOCKED',
  'IN_REVIEW',
  'COMPLETED',
  'CANCELLED',
] as const;
export type BuildSlotStatus = (typeof BUILD_SLOT_STATUSES)[number];

export const PLEDGE_STATUSES = [
  'DRAFT',
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'REVOKED',
  'EXPIRED',
  'INVALIDATED',
  'LEASED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'BLOCKED',
] as const;
export type PledgeStatus = (typeof PLEDGE_STATUSES)[number];

export const RUN_STATUSES = [
  'QUEUED',
  'LEASED',
  'STARTING',
  'RUNNING',
  'PAUSED',
  'BLOCKED_PROVIDER_LIMIT',
  'BLOCKED_POLICY',
  'BLOCKED_INPUT',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
  'LOST',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUNNER_STATUSES = [
  'PAIRING',
  'ONLINE',
  'BUSY',
  'DEGRADED',
  'OFFLINE',
  'REVOKED',
  'UPDATE_REQUIRED',
] as const;
export type RunnerStatus = (typeof RUNNER_STATUSES)[number];

export const RUNNER_OWNERSHIPS = ['PERSONAL', 'PROJECT'] as const;
export type RunnerOwnership = (typeof RUNNER_OWNERSHIPS)[number];

export const AUTHOR_TYPES = ['HUMAN', 'AGENT', 'SYSTEM'] as const;
export type AuthorType = (typeof AUTHOR_TYPES)[number];

export const MEMBERSHIP_KINDS = ['COMMUNITY', 'ACTIVE_BUILDER'] as const;
export type MembershipKind = (typeof MEMBERSHIP_KINDS)[number];

export const QUOTA_CONSUMING_SLOT_STATES: readonly BuildSlotStatus[] = [
  'ACTIVE',
  'PAUSED',
  'IN_REVIEW',
];

export const TERMINAL_RUN_STATUSES: readonly RunStatus[] = [
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
  'LOST',
];

export const TERMINAL_PLEDGE_STATUSES: readonly PledgeStatus[] = [
  'REJECTED',
  'REVOKED',
  'EXPIRED',
  'INVALIDATED',
  'COMPLETED',
  'FAILED',
];
