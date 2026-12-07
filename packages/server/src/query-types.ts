import type { TaskPlanningRequirements } from './task-planning-requirements.js';
import type { TaskSupersession } from './task-supersession.js';
import type { TaskPublicationSummary } from './task-publication-types.js';
import type {
  ExecutionManifest,
  PollAdvisoryInput,
  PollMode,
  PollVoterSnapshot,
  PollWeightPolicy,
} from '@multiplayer/domain';
import type {
  ProfileSkill,
  ProfileLink,
  LedgerEntry,
  Notification,
  NotificationCategory,
  Organization,
  Project,
  ProjectCampaignLink,
  ProjectCampaignStorySection,
  TaskClaim,
  TaskModelRequirement,
  User,
} from './models.js';

export type { JoinRequest } from './models.js';

export interface AuthSessionResult {
  token: string;
  refreshToken: string;
  user: User;
  isNewUser: boolean;
  redirectTo: string;
}

export interface SessionSummary {
  id: string;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  reauthenticatedAt: number | null;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

export interface ProjectJoinLinkSummary {
  id: string;
  projectId: string;
  createdByUserId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
}

export type InboxStateFilter = 'ALL' | 'UNREAD' | 'READ' | 'ARCHIVED';

export interface InboxQuery {
  state?: InboxStateFilter;
  category?: NotificationCategory;
  cursor?: string | null;
  limit?: number;
}

export interface InboxNotification extends Notification {
  category: NotificationCategory | null;
  targetUrl: string | null;
  readAt: number | null;
  archivedAt: number | null;
}

export interface InboxPage {
  items: InboxNotification[];
  nextCursor: string | null;
}

export interface CreateLocalUserInput {
  id?: string;
  email: string;
  username: string;
  displayName: string;
  password: string;
  bio?: string;
}

/**
 * Seeding-only input. Kept out of CreateLocalUserInput on purpose.
 *
 * Signup is a public, unauthenticated entry point, so any privilege field on its
 * input is one careless `{ ...requestBody }` away from letting a stranger ask for
 * `isPlatformAdmin: true` — and the request would be honoured, because nothing
 * downstream distinguished "the seeder asked" from "the caller asked". Platform
 * flags now travel on a separate method that no HTTP route exposes, and the
 * database refuses them from the untrusted role regardless (0019).
 */
export interface SeedUserInput extends CreateLocalUserInput {
  isPlatformAdmin?: boolean;
  isJamHost?: boolean;
}

export interface JamSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  startsAt: number;
  endsAt: number;
}

export interface JamTrackSummary {
  id: string;
  name: string;
}

export interface JamGalleryItem {
  id: string;
  title: string;
  demoUrl: string;
  averageScore: number;
}

export interface ChannelSummary {
  id: string;
  name: string;
}

export interface MemberSummary {
  userId: string;
  role: string;
  sponsored: boolean;
  displayName: string;
}

export interface OrgMemberSummary {
  userId: string;
  role: string;
  displayName: string;
  /** Exact public profile username, or null when no verified profile is available. */
  username: string | null;
}

export interface MessageSummary {
  mentions?: import('./message-mentions.js').MessageMention[];
  id: string;
  body: string;
  createdAt: number;
  authorType: string;
  authorDisplayName: string;
}

export interface TaskSummary {
  planningRequirements?: TaskPlanningRequirements | null;
  supersession?: TaskSupersession | null;
  publication?: TaskPublicationSummary;
  id: string;
  title: string;
  status: string;
  revision: number;
  revisionHash: string;
  projectId: string;
  acceptanceCriteria: readonly string[];
  /** The quest contract a contributor scans first: what, how it is proven, where it may change. */
  goal: string;
  requiredCommands: readonly string[];
  allowedPaths: readonly string[];
  claim: { userId: string; displayName: string; claimedAt: number; note: string | null } | null;
  modelRequirement: TaskModelRequirement | null;
}

export interface PledgeSummary {
  id: string;
  status: string;
  adapter: string;
  taskRevisionHash: string;
}

export interface RunnerSummary {
  id: string;
  name: string;
  status: string;
  ownership: string;
}

export interface SlotSummary {
  id: string;
  title: string;
  status: string;
  taskId: string | null;
  projectId: string;
}

export interface RunSummary {
  id: string;
  status: string;
  branch: string | null;
  projectId: string;
  runnerId: string;
  pullRequestId: string | null;
  taskId: string;
}

export interface RunEventSummary {
  id: string;
  seq: number;
  type: string;
  body: string;
}

export interface PullSummary {
  id: string;
  number: number;
  title: string;
  draft: boolean;
  state: string;
  htmlUrl: string;
}

export interface ProposalSummary {
  approvedOptionKey?: string | null;
  id: string;
  authorUserId: string;
  title: string;
  body: string;
  status: string;
  revision: number;
  pollMode: PollMode;
  pollPolicy: PollWeightPolicy;
  advisory: PollAdvisoryInput | null;
  voteOpenedAt: number | null;
  voteSnapshot: PollVoterSnapshot[];
}

export interface ProposalOptionSummary {
  id: string;
  key: string;
  label: string;
  explanation: string;
  estimatedTokens: {
    min: number;
    max: number;
    basis: string;
    provenance: string;
  } | null;
  estimatedDeveloperMinutes: {
    min: number;
    max: number;
    basis: string;
    provenance: string;
  } | null;
  risks: string[];
  sortOrder: number;
}

export interface VoteSummary {
  proposalId: string;
  userId: string;
  option: string;
}

export interface ReleaseSummary {
  id: string;
  title: string;
  tag: string;
  body: string;
}

export interface PublicProfileView {
  skills: ProfileSkill[];
  links: ProfileLink[];
  username: string;
  displayName: string;
  bio: string;
  projects: Project[];
}

export interface JamDetailView {
  jam: JamSummary;
  tracks: JamTrackSummary[];
  gallery: JamGalleryItem[];
}

export interface ProjectWorkspaceView {
  project: Project;
  channels: ChannelSummary[];
  members: MemberSummary[];
  rail: Project[];
}

export interface ProjectHomeView {
  project: Project;
  slots: SlotSummary[];
  runs: RunSummary[];
  memberCount: number;
}

export interface ProjectTaskListView {
  project: Project;
  tasks: TaskSummary[];
}

export interface ScopedChannelView {
  project: Project;
  channel: ChannelSummary;
  messages: MessageSummary[];
}

export interface ScopedTaskView {
  project: Project;
  task: TaskSummary;
  pledges: PledgeSummary[];
  runners: RunnerSummary[];
}

export interface ScopedRunView {
  project: Project;
  run: RunSummary;
  events: RunEventSummary[];
  pull: PullSummary | null;
  task: TaskSummary | null;
  canCancel: boolean;
}

export interface RunExecutionView {
  run: RunSummary;
  lease: { id: string; revokedAt: number | null } | undefined;
  manifest: { digest: string; manifest: ExecutionManifest } | undefined;
}

export interface ProjectProposalListView {
  project: Project;
  proposals: ProposalSummary[];
}

export interface ScopedProposalView {
  publicationId?: string | null;
  project: Project;
  proposal: ProposalSummary;
  options: ProposalOptionSummary[];
  votes: VoteSummary[];
  yes: number;
  no: number;
  weightedTallies: Array<{ optionKey: string; ballots: number; weight: number }>;
  weightedOutcome: {
    kind: 'NO_VOTES' | 'WINNER' | 'TIE';
    optionKeys: string[];
    weight: number;
  };
  totalVotes: number;
  totalWeight: number;
  currentViewerWeight: number | null;
  canMaintain: boolean;
}

export interface ProjectBuildSlotListView {
  project: Project;
  slots: SlotSummary[];
  activeCount: number;
  max: number;
}

export interface ScopedBuildSlotView {
  project: Project;
  slot: SlotSummary;
  task: TaskSummary | null;
  runs: RunSummary[];
}

export interface ProjectPullListView {
  project: Project;
  pulls: PullSummary[];
}

export interface ScopedPullView {
  project: Project;
  pull: PullSummary;
  run: RunSummary | null;
  events: RunEventSummary[];
  canReview: boolean;
}

export interface ProjectReleaseListView {
  project: Project;
  releases: ReleaseSummary[];
}

export interface ScopedReleaseView {
  project: Project;
  release: ReleaseSummary;
}

export interface ProjectTreasuryView {
  project: Project;
  balanceMicro: number;
}

export interface ProjectOverviewView {
  project: Project;
  tasks: TaskSummary[];
  releases: ReleaseSummary[];
}

export interface ProjectCampaignContentView {
  project: Project;
  cover: {
    url: string;
    altText: string | null;
  } | null;
  links: ProjectCampaignLink[] | null;
  storySections: ProjectCampaignStorySection[] | null;
}

export interface OrganizationMembersView {
  org: Organization;
  members: OrgMemberSummary[];
}

export interface TreasuryLedgerView {
  project: Project;
  entries: LedgerEntry[];
}

export function toTaskSummary(task: {
  planningRequirements?: TaskPlanningRequirements | null;
  supersession?: TaskSupersession | null;
  id: string;
  title: string;
  status: string;
  revision: number;
  revisionHash: string;
  projectId: string;
  fields: {
    acceptanceCriteria: readonly string[];
    goal?: string;
    requiredCommands?: readonly string[];
    allowedPaths?: readonly string[];
  };
  claim: TaskClaim | null;
  modelRequirement: TaskModelRequirement | null;
}, claimantDisplayName?: string): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    revision: task.revision,
    revisionHash: task.revisionHash,
    projectId: task.projectId,
    acceptanceCriteria: task.fields.acceptanceCriteria,
    goal: task.fields.goal ?? '',
    requiredCommands: task.fields.requiredCommands ?? [],
    allowedPaths: task.fields.allowedPaths ?? [],
    claim: task.claim ? {
      userId: task.claim.userId,
      displayName: claimantDisplayName ?? task.claim.userId,
      claimedAt: task.claim.claimedAt,
      note: task.claim.note,
    } : null,
    modelRequirement: task.modelRequirement,
    supersession: task.supersession ?? null,
    planningRequirements: structuredClone(task.planningRequirements ?? null),
  };
}

export function toRunSummary(run: {
  id: string;
  status: string;
  branch: string | null;
  projectId: string;
  runnerId: string;
  pullRequestId: string | null;
  taskId: string;
}): RunSummary {
  return {
    id: run.id,
    status: run.status,
    branch: run.branch,
    projectId: run.projectId,
    runnerId: run.runnerId,
    pullRequestId: run.pullRequestId,
    taskId: run.taskId,
  };
}

export function toSlotSummary(slot: {
  id: string;
  title: string;
  status: string;
  taskId: string | null;
  projectId: string;
}): SlotSummary {
  return {
    id: slot.id,
    title: slot.title,
    status: slot.status,
    taskId: slot.taskId,
    projectId: slot.projectId,
  };
}

export function toPullSummary(pull: {
  id: string;
  number: number;
  title: string;
  draft: boolean;
  state: string;
  htmlUrl: string;
}): PullSummary {
  return {
    id: pull.id,
    number: pull.number,
    title: pull.title,
    draft: pull.draft,
    state: pull.state,
    htmlUrl: pull.htmlUrl,
  };
}

export function toProposalSummary(proposal: {
  approvedOptionKey?: string | null;
  id: string;
  authorUserId: string;
  title: string;
  body: string;
  status: string;
  revision: number;
  pollMode: PollMode;
  pollPolicy: PollWeightPolicy;
  advisory: PollAdvisoryInput | null;
  voteOpenedAt: number | null;
  voteSnapshot: PollVoterSnapshot[];
}): ProposalSummary {
  return {
    id: proposal.id,
    authorUserId: proposal.authorUserId,
    title: proposal.title,
    body: proposal.body,
    status: proposal.status,
    revision: proposal.revision,
    approvedOptionKey: proposal.approvedOptionKey ?? null,
    pollMode: proposal.pollMode,
    pollPolicy: proposal.pollPolicy,
    advisory: proposal.advisory,
    voteOpenedAt: proposal.voteOpenedAt,
    voteSnapshot: proposal.voteSnapshot,
  };
}

export function toReleaseSummary(release: {
  id: string;
  title: string;
  tag: string;
  body: string;
}): ReleaseSummary {
  return { id: release.id, title: release.title, tag: release.tag, body: release.body };
}

export function toRunnerSummary(runner: {
  id: string;
  name: string;
  status: string;
  ownership: string;
}): RunnerSummary {
  return { id: runner.id, name: runner.name, status: runner.status, ownership: runner.ownership };
}

export function toJamSummary(jam: {
  id: string;
  slug: string;
  name: string;
  description: string;
  startsAt: number;
  endsAt: number;
}): JamSummary {
  return {
    id: jam.id,
    slug: jam.slug,
    name: jam.name,
    description: jam.description,
    startsAt: jam.startsAt,
    endsAt: jam.endsAt,
  };
}

export type { ProjectNeedView, PublicProjectNeedView, ProjectNeedsQuery, PublicProjectNeedsQuery, NeedPage } from './project-needs.js';

export type { PublicProjectNeedSummary, PublicProjectNeedSummariesQuery } from './project-needs.js';
