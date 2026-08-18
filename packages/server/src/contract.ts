import type { BillingEvent } from '@multiplayer/billing';
import type {
  Capability,
  EffectiveEntitlements,
  ExecutionManifest,
  ProjectRole,
  TaskRevisionFields,
} from '@multiplayer/domain';
import type { NormalizedGitHubEvent } from '@multiplayer/github';
import type {
  AgentPledge,
  AppDatabase,
  BuildSlot,
  BuildJam,
  CreditAccount,
  ExecutionRun,
  JamScore,
  JamSubmission,
  JamTeam,
  JamTrack,
  Notification,
  Organization,
  JoinRequest,
  Project,
  ProjectInvite,
  ProjectMember,
  Proposal,
  PullRequestCache,
  Release,
  Runner,
  StoredLease,
  StoredManifest,
  Task,
  User,
} from './models.js';
import type {
  AuthSessionResult,
  CreateLocalUserInput,
  JamDetailView,
  JamSummary,
  OrganizationMembersView,
  ProjectBuildSlotListView,
  ProjectJoinLinkSummary,
  ProjectHomeView,
  ProjectOverviewView,
  ProjectProposalListView,
  ProjectPullListView,
  ProjectReleaseListView,
  ProjectTaskListView,
  ProjectTreasuryView,
  ProjectWorkspaceView,
  PublicProfileView,
  RunExecutionView,
  RunnerSummary,
  SessionSummary,
  ScopedBuildSlotView,
  ScopedChannelView,
  ScopedProposalView,
  ScopedPullView,
  ScopedReleaseView,
  ScopedRunView,
  ScopedTaskView,
  TreasuryLedgerView,
} from './query-types.js';

export interface ViewerContext {
  userId: string | null;
  isPlatformAdmin: boolean;
}

export interface AppContract {
  snapshot(): Promise<AppDatabase>;
  viewer(userId: string | null): Promise<ViewerContext>;
  capabilitiesFor(userId: string, project: Project): Promise<Set<Capability>>;
  requireView(userId: string | null, project: Project): Promise<void>;
  requireCap(userId: string, cap: Capability): Promise<void>;
  requireCap(userId: string, project: Project, cap: Capability): Promise<void>;
  userEntitlements(userId: string, at?: number): Promise<EffectiveEntitlements>;
  projectEntitlements(projectId: string, at?: number): Promise<EffectiveEntitlements>;
  canViewOrganization(orgId: string, userId: string | null): Promise<boolean>;
  getOrganization(slug: string, userId: string | null): Promise<Organization>;
  listOrganizationProjects(orgId: string, userId: string | null): Promise<Project[]>;
  getScopedTask(
    projectSlug: string,
    taskId: string,
    userId: string | null,
  ): Promise<{ project: Project; task: Task }>;
  getScopedRun(
    projectSlug: string,
    runId: string,
    userId: string | null,
  ): Promise<{ project: Project; run: ExecutionRun }>;
  getScopedProposal(
    projectSlug: string,
    proposalId: string,
    userId: string | null,
  ): Promise<{ project: Project; proposal: Proposal }>;
  getScopedBuildSlot(
    projectSlug: string,
    slotId: string,
    userId: string | null,
  ): Promise<{ project: Project; slot: BuildSlot }>;
  applyBillingWebhook(signature: string, rawBody: string): Promise<BillingEvent & { duplicate: boolean }>;
  applyGitHubWebhook(
    signature: string,
    eventName: string,
    rawBody: string,
    deliveryId: string,
  ): Promise<NormalizedGitHubEvent & { duplicate: boolean }>;
  searchProjects(userId: string | null, query?: string): Promise<Project[]>;
  getPublicProject(slug: string, userId: string | null): Promise<Project>;
  getProjectBySlug(slug: string, userId: string | null): Promise<Project>;
  signIn(email: string, password: string): Promise<{ token: string; refreshToken: string; user: User }>;
  sessionUser(token: string | null): Promise<User | null>;
  beginGitHubOAuth(input: {
    redirectTo?: string | null;
    reauthSessionToken?: string | null;
  }): Promise<{ state: string; authorizeUrl: string }>;
  completeGitHubOAuth(input: {
    state: string;
    code: string;
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<AuthSessionResult>;
  beginMagicLink(input: {
    email: string;
    redirectTo?: string | null;
    reauthSessionToken?: string | null;
  }): Promise<{ requested: true }>;
  completeMagicLink(input: {
    token: string;
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<AuthSessionResult>;
  claimUsername(userId: string, username: string): Promise<User>;
  listSessions(sessionToken: string): Promise<SessionSummary[]>;
  revokeSession(sessionToken: string, sessionId: string): Promise<void>;
  revokeOtherSessions(sessionToken: string): Promise<{ revoked: number }>;
  signOut(sessionToken: string): Promise<void>;
  refreshSession(refreshToken: string): Promise<{ token: string; refreshToken: string; user: User }>;
  reauthenticate(sessionToken: string, password: string): Promise<void>;
  requireRecentReauth(sessionToken: string): Promise<void>;
  revokeInvite(actorId: string, inviteId: string): Promise<void>;
  createProjectJoinLink(
    actorId: string,
    projectId: string,
    input?: { expiresInMs?: number },
  ): Promise<{ id: string; token: string; expiresAt: number }>;
  revokeProjectJoinLink(actorId: string, projectId: string, linkId: string): Promise<void>;
  listProjectJoinLinks(actorId: string, projectId: string): Promise<ProjectJoinLinkSummary[]>;
  joinProjectByLink(
    userId: string,
    token: string,
  ): Promise<{ member: ProjectMember; projectSlug: string }>;
  requestToJoin(
    userId: string,
    projectId: string,
    input?: { message?: string; linkToken?: string },
  ): Promise<JoinRequest>;
  listJoinRequests(actorId: string, projectId: string): Promise<JoinRequest[]>;
  approveJoinRequest(sessionToken: string, requestId: string): Promise<JoinRequest>;
  denyJoinRequest(sessionToken: string, requestId: string): Promise<JoinRequest>;
  setMemberRole(
    sessionToken: string,
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMember>;
  removeMember(sessionToken: string, projectId: string, userId: string): Promise<void>;
  createOrganization(userId: string, input: { name: string; slug: string }): Promise<Organization>;
  createProject(
    userId: string,
    input: {
      name: string;
      slug: string;
      tagline: string;
      descriptionMarkdown: string;
      visibility: Project['visibility'];
      kind: Project['kind'];
      licenseSpdx?: string | null;
      organizationId?: string | null;
      category?: string;
    },
  ): Promise<Project>;
  followProject(userId: string, projectId: string): Promise<void>;
  joinCommunity(userId: string, projectId: string): Promise<ProjectMember | undefined>;
  inviteToProject(
    actorId: string,
    projectId: string,
    email: string,
    role?: ProjectRole,
  ): Promise<ProjectInvite>;
  acceptInvite(userId: string, token: string): Promise<ProjectInvite>;
  requestBuilder(userId: string, projectId: string): Promise<{ status: 'requested' }>;
  grantBuilder(
    actorId: string,
    projectId: string,
    userId: string,
    sponsored?: boolean,
  ): Promise<ProjectMember>;
  sponsorBuilder(actorId: string, projectId: string, userId: string): Promise<ProjectMember>;
  externalUnsponsoredBuilderCount(userId: string): Promise<number>;
  postMessage(
    userId: string,
    channelId: string,
    body: string,
    nonce?: string,
  ): Promise<import('./models.js').Message>;
  createProposal(userId: string, projectId: string, title: string, body: string): Promise<Proposal>;
  openVote(userId: string, proposalId: string): Promise<Proposal>;
  vote(userId: string, proposalId: string, option: string): Promise<void>;
  decideProposal(userId: string, proposalId: string, approved: boolean): Promise<Proposal>;
  createTask(userId: string, projectId: string, fields: TaskRevisionFields): Promise<Task>;
  updateTask(userId: string, taskId: string, fields: TaskRevisionFields): Promise<Task>;
  activateBuildSlot(
    userId: string,
    projectId: string,
    title: string,
    taskId?: string | null,
  ): Promise<BuildSlot>;
  applyCapacityPass(actorId: string, projectId: string): Promise<void>;
  applyPlan(
    actorUserId: string,
    subjectType: 'user' | 'project' | 'organization',
    subjectId: string,
    planKey: 'builder_plus' | 'project_boost' | 'project_scale',
  ): Promise<void>;
  pairRunner(
    userId: string,
    input: { name: string; ownership: 'PERSONAL' | 'PROJECT'; projectId?: string; publicKey: string },
  ): Promise<Runner>;
  revokeRunner(actorId: string, runnerId: string): Promise<Runner>;
  offerPledge(
    userId: string,
    input: {
      taskId: string;
      runnerId: string;
      adapter: 'codex' | 'simulated';
      capabilityLabel: string;
      maxDurationMs: number;
      maxAttempts: number;
      autoStart: boolean;
      workspaceWrite: boolean;
      networkPolicy: TaskRevisionFields['networkPolicy'];
      signature: string;
    },
  ): Promise<AgentPledge>;
  acceptPledge(
    actorId: string,
    pledgeId: string,
  ): Promise<{
    pledge: AgentPledge;
    run: ExecutionRun;
    lease: StoredLease;
    token: string;
    manifest: StoredManifest;
  }>;
  claimLease(
    runnerId: string,
    token: string,
    presentedDigest: string,
  ): Promise<{ lease: StoredLease; run: ExecutionRun | undefined }>;
  appendRunEvent(
    runId: string,
    type: string,
    body: string,
    leaseToken?: string,
  ): Promise<import('./models.js').RunEvent>;
  markRunRunning(runId: string, leaseToken?: string): Promise<ExecutionRun>;
  checkpointRun(runId: string, checkpoint: string, leaseToken?: string): Promise<ExecutionRun>;
  blockProviderLimit(runId: string, summary: string, leaseToken?: string): Promise<ExecutionRun>;
  completeSimulatedRun(
    runId: string,
    leaseToken?: string,
  ): Promise<{ run: ExecutionRun; pullRequest: import('@multiplayer/github').DraftPullRequest }>;
  getScopedPull(
    projectSlug: string,
    pullNumber: string,
    userId: string | null,
  ): Promise<{ project: Project; pull: PullRequestCache }>;
  reviewPullRequest(
    userId: string,
    projectId: string,
    pullRequestId: string,
    approved: boolean,
  ): Promise<PullRequestCache>;
  cancelRun(userId: string, runId: string): Promise<ExecutionRun>;
  creditTreasury(
    actorId: string,
    projectId: string,
    amountMicro: number,
    reason: string,
  ): Promise<CreditAccount>;
  createJam(
    actorId: string,
    input: { slug: string; name: string; description: string; startsAt: number; endsAt: number },
  ): Promise<BuildJam>;
  addJamTrack(actorId: string, jamId: string, name: string): Promise<JamTrack>;
  registerJamTeam(userId: string, jamId: string, name: string, projectId: string): Promise<JamTeam>;
  submitJam(userId: string, teamId: string, title: string, demoUrl: string): Promise<JamSubmission>;
  scoreSubmission(
    judgeId: string,
    submissionId: string,
    score: number,
    rubric: string,
  ): Promise<JamScore>;
  jamGallery(jamId: string): Promise<Array<JamSubmission & { averageScore: number }>>;
  inbox(userId: string): Promise<Notification[]>;
  createLocalUser(input: CreateLocalUserInput): Promise<User>;
  createRelease(
    userId: string,
    projectId: string,
    input: { title: string; tag: string; body: string },
  ): Promise<Release>;
  listPublicJams(): Promise<JamSummary[]>;
  getJamBySlug(jamSlug: string): Promise<JamDetailView>;
  listActorProjects(userId: string): Promise<Project[]>;
  listPersonalRunners(userId: string): Promise<RunnerSummary[]>;
  getPublicProfile(username: string): Promise<PublicProfileView>;
  loadProjectWorkspace(projectSlug: string, viewerId: string | null): Promise<ProjectWorkspaceView>;
  listProjectHome(projectSlug: string, viewerId: string | null): Promise<ProjectHomeView>;
  listProjectTasks(projectSlug: string, viewerId: string | null): Promise<ProjectTaskListView>;
  getScopedChannel(
    projectSlug: string,
    channelId: string,
    viewerId: string | null,
  ): Promise<ScopedChannelView>;
  getScopedTaskView(
    projectSlug: string,
    taskId: string,
    viewerId: string | null,
  ): Promise<ScopedTaskView>;
  getScopedRunView(
    projectSlug: string,
    runId: string,
    viewerId: string | null,
  ): Promise<ScopedRunView>;
  getRunExecution(
    projectSlug: string,
    runId: string,
    viewerId: string | null,
  ): Promise<RunExecutionView>;
  listProjectProposals(
    projectSlug: string,
    viewerId: string | null,
  ): Promise<ProjectProposalListView>;
  getScopedProposalView(
    projectSlug: string,
    proposalId: string,
    viewerId: string | null,
  ): Promise<ScopedProposalView>;
  listProjectBuildSlots(
    projectSlug: string,
    viewerId: string | null,
  ): Promise<ProjectBuildSlotListView>;
  getScopedBuildSlotView(
    projectSlug: string,
    slotId: string,
    viewerId: string | null,
  ): Promise<ScopedBuildSlotView>;
  listProjectPulls(projectSlug: string, viewerId: string | null): Promise<ProjectPullListView>;
  getScopedPullView(
    projectSlug: string,
    pullNumber: string,
    viewerId: string | null,
  ): Promise<ScopedPullView>;
  listProjectReleases(
    projectSlug: string,
    viewerId: string | null,
  ): Promise<ProjectReleaseListView>;
  getScopedRelease(
    projectSlug: string,
    releaseId: string,
    viewerId: string | null,
  ): Promise<ScopedReleaseView>;
  listProjectMembers(projectSlug: string, viewerId: string | null): Promise<ProjectWorkspaceView>;
  getProjectTreasury(projectSlug: string, viewerId: string | null): Promise<ProjectTreasuryView>;
  listPublicProjectOverview(
    projectSlug: string,
    viewerId: string | null,
  ): Promise<ProjectOverviewView>;
  listOrganizationMembers(
    orgSlug: string,
    viewerId: string | null,
  ): Promise<OrganizationMembersView>;
  listTreasuryLedger(projectSlug: string, viewerId: string | null): Promise<TreasuryLedgerView>;
}

export type { ExecutionManifest };
export type {
  AuthSessionResult,
  CreateLocalUserInput,
  JamDetailView,
  JamSummary,
  OrganizationMembersView,
  ProjectBuildSlotListView,
  ProjectHomeView,
  ProjectJoinLinkSummary,
  ProjectOverviewView,
  ProjectProposalListView,
  ProjectPullListView,
  ProjectReleaseListView,
  ProjectTaskListView,
  ProjectTreasuryView,
  ProjectWorkspaceView,
  PublicProfileView,
  RunExecutionView,
  RunnerSummary,
  SessionSummary,
  ScopedBuildSlotView,
  ScopedChannelView,
  ScopedProposalView,
  ScopedPullView,
  ScopedReleaseView,
  ScopedRunView,
  ScopedTaskView,
  TreasuryLedgerView,
} from './query-types.js';
