import type { TaskPlanningRequirements, TaskPlanningSourceEvidence } from './task-planning-requirements.js';
import type { TaskSupersession } from './task-supersession.js';
import type { AuthorType, BuildSlotStatus, Capability, ExecutionManifest, OrgRole, PledgeStatus, PollAdvisoryInput, PollMode, PollVoterSnapshot, PollWeightPolicy, ProjectKind, ProjectRole, ProjectStatus, ProjectVisibility, ProposalStatus, RunStatus, RunnerOwnership, RunnerStatus, TaskRevisionFields, TaskStatus } from '@multiplayer/domain';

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

/** A user row as it may appear in a file written before this wave. */
export type PersistedUser = Omit<StoredUser, 'isJamHost' | 'usernameClaimedAt' | 'emailVerifiedAt'> &
  Partial<Pick<StoredUser, 'isJamHost' | 'usernameClaimedAt' | 'emailVerifiedAt'>>;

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

export interface RefreshTokenRecord {
  id: string;
  sessionId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  consumedAt: number | null;
}

export interface OAuthIdentityRecord {
  id: string;
  userId: string;
  provider: 'github';
  providerUserId: string;
  login: string;
  createdAt: number;
}

export interface OAuthStateRecord {
  id: string;
  stateHash: string;
  provider: 'github';
  purpose: 'sign_in' | 'reauth' | 'verify';
  sessionId: string | null;
  redirectTo: string;
  codeVerifier: string | null;
  createdAt: number;
  expiresAt: number;
  consumedAt: number | null;
  claimHash: string | null;
  claimExpiresAt: number | null;
  stagedProviderUserId: string | null;
  stagedLogin: string | null;
  stagedEmail: string | null;
  stagedDisplayName: string | null;
  stagedAt: number | null;
  completionExpiresAt: number | null;
}

export interface MagicLinkTokenRecord {
  id: string;
  email: string;
  userId: string | null;
  purpose: 'sign_in' | 'reauth' | 'verify';
  sessionId: string | null;
  redirectTo: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  consumedAt: number | null;
}

export interface ProjectJoinLinkRecord {
  id: string;
  projectId: string;
  tokenHash: string;
  createdByUserId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
}

export interface EmailRecord {
  id: string;
  toAddress: string;
  subject: string;
  body: string;
  createdAt: number;
  sentAt: number | null;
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

export interface BuilderAccessRequest {
  id: string;
  projectId: string;
  userId: string;
  status: 'PENDING' | 'APPROVED';
  version: number;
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

export interface OrganizationMember {
  organizationId: string;
  userId: string;
  role: OrgRole;
}

export interface ProjectCampaignLink {
  label: string;
  url: string;
}

export interface ProjectCampaignStorySection {
  heading: string;
  bodyMarkdown: string;
}

export interface ProjectCampaignContentRecord {
  projectId: string;
  coverAltText: string | null;
  links: ProjectCampaignLink[] | null;
  storySections: ProjectCampaignStorySection[] | null;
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

/** Durable invite state. Bearer material is returned once and never persisted. */
export interface StoredProjectInvite extends Omit<ProjectInvite, 'token'> {
  tokenHash: string;
}

export interface Channel {
  id: string;
  projectId: string;
  name: string;
  topic: string;
  kind: 'text' | 'announcement';
}

export interface Message {
  /** Null/absent on legacy top-level messages. */
  threadRootId?: string | null;
  id: string;
  projectId: string;
  channelId: string;
  authorUserId: string | null;
  authorType: AuthorType;
  body: string;
  createdAt: number;
  deletedAt: number | null;
  nonce: string;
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

export interface ProposalVote {
  proposalId: string;
  userId: string;
  option: string;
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
  createdAt: number;
}

export interface BuildSlot {
  id: string;
  projectId: string;
  title: string;
  status: BuildSlotStatus;
  taskId: string | null;
  createdAt: number;
}

export interface Runner {
  id: string;
  ownership: RunnerOwnership;
  ownerUserId: string | null;
  projectId: string | null;
  name: string;
  status: RunnerStatus;
  publicKey: string;
  pairingCodeHash: string | null;
  createdAt: number;
}

export interface AgentPledge {
  id: string;
  projectId: string;
  taskId: string;
  taskRevisionHash: string;
  runnerId: string;
  contributorId: string;
  adapter: 'codex' | 'simulated';
  capabilityLabel: string;
  maxDurationMs: number;
  maxAttempts: number;
  autoStart: boolean;
  workspaceWrite: boolean;
  networkPolicy: TaskRevisionFields['networkPolicy'];
  status: PledgeStatus;
  signature: string;
  expiresAt: number;
  createdAt: number;
}

export interface StoredManifest {
  id: string;
  digest: string;
  manifest: ExecutionManifest;
}

export interface StoredLease {
  id: string;
  pledgeId: string;
  runId: string;
  runnerId: string;
  manifestId: string;
  manifestDigest: string;
  tokenHash: string;
  expiresAt: number;
  claimedAt: number | null;
  revokedAt: number | null;
}

export interface ExecutionRun {
  id: string;
  projectId: string;
  taskId: string;
  pledgeId: string;
  runnerId: string;
  status: RunStatus;
  branch: string | null;
  pullRequestId: string | null;
  checkpoint: string | null;
  createdAt: number;
}

export interface RunEvent {
  id: string;
  runId: string;
  seq: number;
  type: string;
  body: string;
  createdAt: number;
}

export interface CreditAccount {
  id: string;
  ownerType: 'project' | 'organization';
  ownerId: string;
  balanceMicro: number;
}

export interface LedgerEntry {
  id: string;
  accountId: string;
  amountMicro: number;
  reason: string;
  createdAt: number;
  actorUserId: string | null;
}

export interface BuildJam {
  id: string;
  slug: string;
  name: string;
  description: string;
  startsAt: number;
  endsAt: number;
  sponsorUserId: string;
}

export interface JamTrack {
  id: string;
  jamId: string;
  name: string;
}

export interface JamTeam {
  id: string;
  jamId: string;
  name: string;
  projectId: string;
}

export interface JamSubmission {
  id: string;
  jamId: string;
  teamId: string;
  projectId: string;
  title: string;
  demoUrl: string;
  releaseId: string | null;
}

export interface JamScore {
  submissionId: string;
  judgeUserId: string;
  score: number;
  rubric: string;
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

export interface PullRequestCache {
  id: string;
  projectId: string;
  number: number;
  title: string;
  draft: boolean;
  state: string;
  htmlUrl: string;
}

export interface Release {
  id: string;
  projectId: string;
  title: string;
  tag: string;
  body: string;
  createdAt: number;
}

export interface AuditEvent {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: number;
}

export interface WebhookDelivery {
  id: string;
  source: 'billing' | 'github';
  receivedAt: number;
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

export interface GitHubConnectionStateRecord {
  id: string;
  stateHash: string;
  userId: string;
  projectId: string | null;
  purpose: 'identity' | 'project_creation' | 'project_connection';
  createdAt: number;
  expiresAt: number;
  consumedAt: number | null;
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
export interface UserProfileDetails { userId: string; skills: ProfileSkill[]; links: ProfileLink[] }

/** Open statuses a quest's Record moves to DONE (TD-306, migration 0072). */
export const QUEST_DONE_FROM: ReadonlySet<string> = new Set(['BACKLOG', 'READY', 'CLAIMED', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED']);

export type { Capability };
