import type { TaskPlanningRequirements } from './task-planning-requirements.js';
import type { TaskSupersession } from './task-supersession.js';
import type { TaskPublicationSummary } from './task-publication-types.js';
import type { PollAdvisoryInput, PollMode, PollVoterSnapshot, PollWeightPolicy } from '@multiplayer/domain';
import type { ProfileSkill, ProfileLink, Notification, NotificationCategory, Project, ProjectCampaignLink, ProjectCampaignStorySection, TaskClaim, TaskModelRequirement, User } from './models.js';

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

export interface MemberSummary {
  userId: string;
  role: string;
  sponsored: boolean;
  displayName: string;
  /** Their public profile's address, when they have chosen one. */
  username?: string | null;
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
  /** `username` is filled where the name links to the person's profile (the single quest view). */
  claim: { userId: string; displayName: string; username?: string | null; claimedAt: number; note: string | null } | null;
  modelRequirement: TaskModelRequirement | null;
}

export interface PledgeSummary {
  id: string;
  status: string;
  adapter: string;
  taskRevisionHash: string;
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

export interface PublicProfileView {
  skills: ProfileSkill[];
  links: ProfileLink[];
  username: string;
  displayName: string;
  bio: string;
  projects: Project[];
}

export interface ProjectWorkspaceView {
  project: Project;
  members: MemberSummary[];
  rail: Project[];
}

export interface ProjectHomeView {
  project: Project;
  memberCount: number;
}

export interface ProjectTaskListView {
  project: Project;
  tasks: TaskSummary[];
}

export interface ScopedTaskView {
  /** Opaque precondition for a maintainer releasing the claim shown on the quest page. */
  claimVersion?: string;
  project: Project;
  task: TaskSummary;
  pledges: PledgeSummary[];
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

export interface ProjectOverviewView {
  /** Present only after the project has saved a live quest plan. Includes empty waves. */
  questWaves?: import('./quest-plan.js').QuestPlanWave[];
  project: Project;
  tasks: TaskSummary[];
  /** The same viewer-scoped subset the project list shows with its available filter. */
  availableTaskIds: string[];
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
