import type { TaskPlanningRequirements, TaskPlanningSourceEvidence } from './task-planning-requirements.js';
import type { TaskSupersession } from './task-supersession.js';
import type { Capability, PollAdvisoryInput, PollMode, PollVoterSnapshot, PollWeightPolicy, ProjectKind, ProjectRole, ProjectStatus, ProjectVisibility, ProposalStatus, TaskRevisionFields, TaskStatus } from '@multiplayer/domain';

/**
 * What a caller of the contract gets back. No password hash: the field used to be here and
 * required, so `signIn` and `sessionUser` handed the hash to their caller, and the two
 * backends did not even agree on what they handed over — Postgres reads users through a
 * helper that omits the hash and substituted an empty string, while the in-memory backend
 * returned the live stored value. A reviewer found the divergence by calling `sessionUser`
 * on both. One route serializing a `User` would have published every hash it touched.
 *
 * The Wave 2 fields are required rather than optional. They were optional because rows
 * written before this wave lack them, which is a fact about persisted input, not about what
 * a reader may assume — `hydrateUser` is where that gap is closed.
 */
export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  locale: 'en' | 'es';
  isPlatformAdmin: boolean;
  isJamHost: boolean;
  createdAt: number;
  /** Null until onboarding claims a username; hydrateUser defaults a missing value to createdAt. */
  usernameClaimedAt: number | null;
  /**
   * When control of this mailbox was proven (magic-link completion, or an OAuth
   * provider reporting it verified). Null means the address is asserted but
   * unproven, which is not a claim on the account: OAuth email-linking requires
   * this to be set, or pre-registering somebody's address would capture their
   * provider sign-in.
   */
  emailVerifiedAt: number | null;
}

/** A row in the in-memory store. The hash lives here and is never returned to a caller. */
export interface StoredUser extends User {
  passwordHash: string;
}

/**
 * Strips the hash and copies the row. The copy matters as much as the strip: the in-memory
 * backend used to hand out live references, so an object a caller was holding changed
 * underneath them when the account transferred, while Postgres returned a snapshot. Same
 * interface, two different rules about time.
 */
export function publicUser(row: StoredUser): User {
  const { passwordHash: _passwordHash, ...rest } = row;
  return { ...rest };
}

export interface Session {
  id: string;
  userId: string;
  /** SHA-256 of the raw token on both backends from migration 0012 onward. */
  token: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  lastUsedAt: number | null;
  reauthenticatedAt: number | null;
  ip: string | null;
  userAgent: string | null;
  /** File backend only: the provider session this one came from (Postgres: external_session_links). */
  externalSession?: { provider: 'clerk'; id: string };
}

export interface JoinRequest {
  id: string;
  projectId: string;
  userId: string;
  message: string;
  status: 'PENDING' | 'APPROVED' | 'DENIED';
  createdAt: number;
  decidedAt: number | null;
  decidedByUserId: string | null;
}

export interface Organization {
  description: string;
  websiteUrl: string | null;
  id: string;
  slug: string;
  name: string;
  billingAccountId: string;
  createdAt: number;
}

export interface ProjectCampaignLink {
  label: string;
  url: string;
}

export interface ProjectCampaignStorySection {
  heading: string;
  bodyMarkdown: string;
}

export interface Project {
  /** Grandfathered public project created during the free beta. */
  betaFree?: boolean;
  id: string;
  organizationId: string | null;
  ownerUserId: string;
  slug: string;
  name: string;
  tagline: string;
  descriptionMarkdown: string;
  visibility: ProjectVisibility;
  kind: ProjectKind;
  status: ProjectStatus;
  licenseSpdx: string | null;
  coverObjectKey: string | null;
  category: string;
  createdAt: number;
  archivedAt: number | null;
}

export interface ProjectMember {
  projectId: string;
  userId: string;
  role: ProjectRole;
  sponsored: boolean;
  createdAt: number;
}

export interface ProjectInvite {
  id: string;
  projectId: string;
  email: string;
  role: ProjectRole;
  token: string;
  createdAt: number;
  createdByUserId?: string;
  expiresAt?: number;
  acceptedAt?: number | null;
  acceptedByUserId?: string | null;
  revokedAt?: number | null;
}

export interface Proposal {
  /** Absent/null on older decisions: no selected alternative was recorded. */
  approvedOptionKey?: string | null;
  id: string;
  projectId: string;
  authorUserId: string;
  title: string;
  body: string;
  status: ProposalStatus;
  revision: number;
  pollMode: PollMode;
  pollPolicy: PollWeightPolicy;
  advisory: PollAdvisoryInput | null;
  voteOpenedAt: number | null;
  voteSnapshot: PollVoterSnapshot[];
  createdAt: number;
}

export interface ProposalOption {
  id: string;
  proposalId: string;
  key: string;
  label: string;
  explanation: string;
  estimatedTokenMin: number | null;
  estimatedTokenMax: number | null;
  estimateBasis: string | null;
  estimateProvenance: string | null;
  estimatedDeveloperMinutesMin: number | null;
  estimatedDeveloperMinutesMax: number | null;
  developerEstimateBasis: string | null;
  developerEstimateProvenance: string | null;
  risks: string[];
  sortOrder: number;
}

export interface TaskClaim {
  userId: string;
  claimedAt: number;
  note: string | null;
  previousStatus: 'BACKLOG' | 'READY';
}

export interface TaskReleaseReceipt {
  id: string;
  status: TaskStatus;
  claim: null;
  released: true;
}

export const TASK_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type TaskEffortLevel = (typeof TASK_EFFORT_LEVELS)[number];

export interface TaskModelOption {
  provider: string;
  model: string;
  minEffort: TaskEffortLevel | null;
}

export interface TaskModelRequirement {
  allowed: TaskModelOption[];
  note: string | null;
}

/** What a new quest can be saved with, beyond its fields. */
export interface NewQuestOptions {
  sizeClass?: import('@multiplayer/domain').GauntletSizeClass;
  publish?: boolean;
}

export interface Task {
  planningRequirements?: TaskPlanningRequirements | null;
  planningSourceEvidence?: TaskPlanningSourceEvidence | null;
  /** Null/absent in older data; planning closure, not completed work. */
  supersession?: TaskSupersession | null;
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  revision: number;
  revisionId: string;
  revisionHash: string;
  fields: TaskRevisionFields;
  claim: TaskClaim | null;
  modelRequirement: TaskModelRequirement | null;
  /** Set when a maintainer marked the quest done with the pull request that merged it. */
  completion?: { pullNumber: number; markedBy: string; markedAt: number } | null;
  createdAt: number;
}

export interface LedgerEntry {
  id: string;
  accountId: string;
  amountMicro: number;
  reason: string;
  createdAt: number;
  actorUserId: string | null;
}

export type NotificationCategory =
  | 'GENERAL'
  | 'MENTION'
  | 'REPLY'
  | 'PROJECT'
  | 'PROPOSAL'
  | 'TASK'
  | 'REVIEW'
  | 'RELEASE'
  | 'JAM';

export interface Notification {
  mentionMessageId?: string | null;
  replyMessageId?: string | null;
  id: string;
  userId: string;
  title: string;
  body: string;
  read: boolean;
  category?: NotificationCategory | null;
  targetUrl?: string | null;
  readAt?: number | null;
  archivedAt?: number | null;
  createdAt: number;
}

export interface SourceControlIdentityRecord {
  id: string;
  userId: string;
  provider: 'github';
  providerUserId: string;
  providerNodeId: string;
  login: string;
  createdAt: number;
  refreshedAt: number;
}

export interface GitHubRepositoryCandidateRecord {
  id: string;
  connectionId: string;
  userId: string;
  projectId: string | null;
  installationId: number;
  installationAccountId: number;
  installationAccountNodeId: string;
  installationAccountLogin: string;
  repositoryId: number;
  repositoryNodeId: string;
  name: string;
  fullName: string;
  ownerId: number;
  ownerNodeId: string;
  ownerLogin: string;
  htmlUrl: string;
  defaultBranch: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  permissions: Partial<Record<'admin' | 'maintain' | 'push' | 'pull', boolean>> | null;
  expiresAt: number;
  createdProjectId: string | null;
  creationInput: {
    project: {
      name: string;
      slug: string;
      tagline: string;
      descriptionMarkdown: string;
      visibility: Project['visibility'];
      kind: Project['kind'];
      licenseSpdx: string | null;
      organizationId: string | null;
      category: string;
    };
    orderedMediaIds: string[];
  } | null;
}

export interface ProjectRepositoryConnection {
  id: string;
  projectId: string;
  provider: 'github';
  installationId: number;
  providerRepositoryId: string;
  repositoryNodeId: string;
  ownerProviderId: string;
  ownerNodeId: string;
  ownerLogin: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  licenseKey: string | null;
  licenseName: string | null;
  licenseSpdx: string | null;
  licenseHtmlUrl: string | null;
  licensePath: string | null;
  connectedByUserId: string;
  createdAt: number;
  refreshedAt: number;
}

export interface ProfileSkill { id: string; name: string }
export interface ProfileLink { id: string; label: string; url: string }

export type { Capability };
