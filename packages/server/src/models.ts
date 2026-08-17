import type {
  AuthorType,
  BuildSlotStatus,
  Capability,
  EntitlementGrant,
  ExecutionManifest,
  OrgRole,
  PledgeStatus,
  ProjectKind,
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
  ProposalStatus,
  RunStatus,
  RunnerOwnership,
  RunnerStatus,
  TaskRevisionFields,
  TaskStatus,
} from '@multiplayer/domain';

export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  passwordHash: string;
  bio: string;
  locale: 'en' | 'es';
  isPlatformAdmin: boolean;
  isJamHost?: boolean;
  createdAt: number;
}

export interface Session {
  id: string;
  userId: string;
  token: string;
  createdAt: number;
  expiresAt: number;
}

export interface Organization {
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

export interface Project {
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
}

export interface Channel {
  id: string;
  projectId: string;
  name: string;
  topic: string;
  kind: 'text' | 'announcement';
}

export interface Message {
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
  id: string;
  projectId: string;
  authorUserId: string;
  title: string;
  body: string;
  status: ProposalStatus;
  revision: number;
  createdAt: number;
}

export interface ProposalVote {
  proposalId: string;
  userId: string;
  option: string;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  revision: number;
  revisionId: string;
  revisionHash: string;
  fields: TaskRevisionFields;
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

export interface Notification {
  id: string;
  userId: string;
  title: string;
  body: string;
  read: boolean;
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

export interface AppDatabase {
  users: User[];
  sessions: Session[];
  organizations: Organization[];
  organizationMembers: OrganizationMember[];
  projects: Project[];
  projectMembers: ProjectMember[];
  projectInvites: ProjectInvite[];
  projectFollows: Array<{ projectId: string; userId: string }>;
  channels: Channel[];
  messages: Message[];
  proposals: Proposal[];
  proposalVotes: ProposalVote[];
  tasks: Task[];
  buildSlots: BuildSlot[];
  runners: Runner[];
  pledges: AgentPledge[];
  manifests: StoredManifest[];
  leases: StoredLease[];
  runs: ExecutionRun[];
  runEvents: RunEvent[];
  grants: EntitlementGrant[];
  creditAccounts: CreditAccount[];
  ledger: LedgerEntry[];
  jams: BuildJam[];
  jamTracks: JamTrack[];
  jamTeams: JamTeam[];
  jamSubmissions: JamSubmission[];
  jamScores: JamScore[];
  notifications: Notification[];
  pullRequests: PullRequestCache[];
  releases: Release[];
  audit: AuditEvent[];
  outbox: Array<{ id: string; type: string; payload: unknown; createdAt: number }>;
  webhookDeliveries: WebhookDelivery[];
}

export function emptyDatabase(): AppDatabase {
  return {
    users: [],
    sessions: [],
    organizations: [],
    organizationMembers: [],
    projects: [],
    projectMembers: [],
    projectInvites: [],
    projectFollows: [],
    channels: [],
    messages: [],
    proposals: [],
    proposalVotes: [],
    tasks: [],
    buildSlots: [],
    runners: [],
    pledges: [],
    manifests: [],
    leases: [],
    runs: [],
    runEvents: [],
    grants: [],
    creditAccounts: [],
    ledger: [],
    jams: [],
    jamTracks: [],
    jamTeams: [],
    jamSubmissions: [],
    jamScores: [],
    notifications: [],
    pullRequests: [],
    releases: [],
    audit: [],
    outbox: [],
    webhookDeliveries: [],
  };
}

export function hydrateDatabase(partial: Partial<AppDatabase> = {}): AppDatabase {
  return {
    ...emptyDatabase(),
    ...partial,
    webhookDeliveries: partial.webhookDeliveries ?? [],
  };
}

export type { Capability };
