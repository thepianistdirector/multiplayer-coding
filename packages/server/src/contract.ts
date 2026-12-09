import type { MaintainerReviewBrief, SubmitMaintainerReviewInput } from './task-publication-maintainer-review.js';
import type { ProjectNeedsQuery, PublicProjectNeedsQuery, PublishProjectNeedInput, UpdateProjectNeedInput, SetProjectNeedStatusInput, NeedPage, ProjectNeedView, PublicProjectNeedView } from './project-needs.js';
import type { MessageThreadQuery, MessageThreadPage, MessageThreadSummary } from './message-threads.js';
import type { MessageReactionKey, MessageReactionState } from './message-reactions.js';
import type { ScopedChannelMetadata, ChannelHistoryQuery, ChannelHistoryPage, ChannelReadState, ChannelUnreadList } from './channel-history.js';
import type { ProjectProgress, ConfirmProjectProgressBaselineResult, PublicProjectCard } from './project-progress.js';
import type { ProjectRoadmapView, UpdateProjectRoadmapInput } from './project-roadmap.js';
import type { CreateTaskQuestionInput, RecordTaskQuestionDecisionInput, TaskQuestionView, TaskQuestionDecisionView, QuestionPage, QuestionPageQuery } from './task-questions.js';
import type { ContactEmailService } from './contact-email.js';
import type { FeedbackInput, FeedbackContext, FeedbackResult } from './feedback.js';
import type { OrganizationDetailsPatch } from './organization-details.js';
import type { ProfileDetailsPatch } from './profile-details.js';
import type { ChannelConversationPage, ChannelConversationQuery } from './channel-conversation.js';
import type { TaskPlanningRequirements, TaskPlanningCompleteness } from './task-planning-requirements.js';
import type { CreateStagedProjectMediaInput, ProjectMedia, ProjectMediaSelection, StagedProjectMedia, UpdateProjectMediaInput } from './project-media.js';
import type { CreateTaskPublicationCorrectionInput, TaskPublicationCorrectionResult, TaskPublicationCorrectionLookup } from './task-publication-corrections.js';
import type { TaskReviewMessageQuery, TaskReviewMessagePage } from './task-review-messages.js';
import type { UpdateProjectCampaignContentInput } from './project-campaign-write.js';
import type { UpdateProjectIdentityInput } from './project-identity.js';
import type { UpdateProjectCategoryInput } from './project-category.js';
import type { TaskPageRequest, ProjectTaskPage } from './task-list-page.js';
import type { PublicQuest } from './public-quests.js';
import type { PublishedTaskPlanRequest, PublishedTaskPlanPage, PublishedTaskPlanHeaderPage, PublishedTaskPlanTaskRequest, PublishedTaskPlanTaskPage } from './task-publication-plans.js';
import type { GitHubConnectionCompletion } from './source-control.js';
import type { CloseQuestInput, SupersedeLegacyTaskInput } from './task-supersession.js';
import type { CreateProjectFields } from './project-create.js';
import type { SaveTaskPublicationDraftInput, SubmitTaskPublicationDraftInput, TaskPublicationDraft, SubmitTaskPublicationInput, TaskPublication, WithdrawTaskPublicationInput } from './task-publication-types.js';
import type { BillingEvent } from '@multiplayer/billing';
import type {
  Capability,
  EffectiveEntitlements,
  ExecutionManifest,
  ProposalAnalysisUpdateInput,
  ProposalPollInput,
  ProjectRole,
  TaskRevisionFields,
} from '@multiplayer/domain';
import type { NormalizedGitHubEvent } from '@multiplayer/github';
import type { TaskWorkBrief } from './task-work-brief.js';
import type { SupabaseVerifiedIdentity } from './auth/supabase-provider.js';
import type {
  SourceControlIdentityRecord,
  GitHubRepositoryCandidateRecord,
  ProjectRepositoryConnection,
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
  Message,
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
  TaskModelRequirement,
  TaskReleaseReceipt,
  User,
} from './models.js';
import type {
  AuthSessionResult,
  CreateLocalUserInput,
  SeedUserInput,
  InboxNotification,
  InboxPage,
  InboxQuery,
  JamDetailView,
  JamSummary,
  OrganizationMembersView,
  ProjectBuildSlotListView,
  ProjectJoinLinkSummary,
  ProjectHomeView,
  ProjectCampaignContentView,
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

/**
 * Creates users with platform privileges. Fixtures and local seeding only.
 *
 * Deliberately NOT part of AppContract. Round 9 took the privilege fields off
 * createLocalUser because signup is public and a spread request body would have
 * honoured `isPlatformAdmin: true` from a stranger — but putting the replacement on
 * AppContract only moved the door, since every route handler is handed an
 * AppContract. A reviewer minted an administrator through it in one call.
 *
 * Keeping it on a separate interface makes the restriction something the compiler
 * enforces rather than something a comment requests: code holding an AppContract
 * cannot call this, so exposing it requires deliberately widening a signature.
 */
export interface TrustedSeeding {
  createSeedUser(input: SeedUserInput): Promise<User>;
  createSeedProject(actorId: string, input: CreateProjectFields): Promise<Project>;
}

/**
 * Dumping the whole store is an in-memory affordance, not a backend-agnostic one. It sat on
 * AppContract, where Postgres could only answer by throwing UnsupportedError — the interface
 * said every backend does this and one of the two never could. Callers that genuinely want a
 * dump (persistence, fixtures) hold a MultiplayerApp already.
 */
export interface MemorySnapshot {
  snapshot(): Promise<AppDatabase>;
}

export interface AppContract {
  createTaskQuestion(
    actorId: string,
    projectSlug: string,
    input: CreateTaskQuestionInput,
  ): Promise<TaskQuestionView>;
  getTaskQuestion(
    projectSlug: string,
    questionId: string,
    viewerId: string | null,
  ): Promise<TaskQuestionView>;
  listTaskQuestions(
    projectSlug: string,
    taskId: string,
    viewerId: string | null,
    query?: QuestionPageQuery,
  ): Promise<QuestionPage<TaskQuestionView>>;
  recordTaskQuestionDecision(
    actorId: string,
    projectSlug: string,
    questionId: string,
    input: RecordTaskQuestionDecisionInput,
  ): Promise<{ recorded: TaskQuestionDecisionView; question: TaskQuestionView }>;
  listTaskQuestionDecisions(
    projectSlug: string,
    questionId: string,
    viewerId: string | null,
    query?: QuestionPageQuery,
  ): Promise<QuestionPage<TaskQuestionDecisionView>>;

  /** Trusted host-only webhook service; never expose through unsigned user or MCP transport. */
  contactEmail?: ContactEmailService | undefined;
  feedbackAvailable(): boolean;
  /** Host must derive context from its trusted proxy boundary, never request JSON. */
  submitFeedback(input: FeedbackInput, context: FeedbackContext): Promise<FeedbackResult>;
  getFeedbackStatus(nonce: string): Promise<FeedbackResult>;

  createStagedProjectMedia(actorId: string, input: CreateStagedProjectMediaInput): Promise<StagedProjectMedia>;
  listStagedProjectMedia(actorId: string): Promise<StagedProjectMedia[]>;
  listProjectMedia(slug: string, viewerId: string | null): Promise<ProjectMedia[]>;
  readProjectMedia(id: string, viewerId: string | null): Promise<{ media: ProjectMedia; bytes: Uint8Array } | null>;
  deleteStagedProjectMedia(actorId: string, id: string): Promise<void>;
  updateStagedProjectMediaDetails(actorId: string, selections: ProjectMediaSelection[]): Promise<StagedProjectMedia[]>;
  updateProjectMedia(actorId: string, slug: string, input: UpdateProjectMediaInput): Promise<ProjectMedia[]>;

  beginGitHubRepositoryConnection(actorId: string, projectSlug?: string | null, purpose?: 'identity' | 'project_creation' | 'project_connection'): Promise<{ authorizationUrl: string; expiresAt: number }>;
  completeGitHubRepositoryConnection(actorId: string, input: { state: string; code: string; signal?: AbortSignal }): Promise<GitHubConnectionCompletion>;
  cancelGitHubRepositoryConnection(actorId: string, state: string): Promise<{ connectionId: string; projectSlug: string | null; purpose: 'identity' | 'project_creation' | 'project_connection' }>;
  getSourceControlIdentity(actorId: string): Promise<SourceControlIdentityRecord | null>;
  listGitHubRepositoryCandidates(actorId: string, projectSlug?: string | null): Promise<GitHubRepositoryCandidateRecord[]>;
  verifyGitHubRepositoryCandidate(actorId: string, candidateId: string): Promise<GitHubRepositoryCandidateRecord>;
  connectGitHubRepository(actorId: string, input: { projectSlug: string; candidateId: string }): Promise<ProjectRepositoryConnection>;
  getProjectRepositoryConnection(projectSlug: string, viewerId: string | null): Promise<ProjectRepositoryConnection | null>;

  viewer(userId: string | null): Promise<ViewerContext>;
  capabilitiesFor(userId: string, project: Project): Promise<Set<Capability>>;
  requireView(userId: string | null, project: Project): Promise<void>;
  requireCap(userId: string, cap: Capability): Promise<void>;
  requireCap(userId: string, project: Project, cap: Capability): Promise<void>;
  userEntitlements(userId: string, at?: number): Promise<EffectiveEntitlements>;
  projectEntitlements(projectId: string, at?: number): Promise<EffectiveEntitlements>;
  canViewOrganization(orgId: string, userId: string | null): Promise<boolean>;
  updateOrganizationDetails(actorId: string, slug: string, input: OrganizationDetailsPatch, expected?: OrganizationDetailsPatch): Promise<Organization>;
  getOrganization(slug: string, userId: string | null): Promise<Organization>;
  listOrganizationProjects(orgId: string, userId: string | null): Promise<Project[]>;
  getScopedTask(
    projectSlug: string,
    taskId: string,
    userId: string | null,
  ): Promise<{ project: Project; task: Task }>;
  getTaskWorkBrief(
    projectSlug: string,
    taskId: string,
    viewerId: string | null,
  ): Promise<TaskWorkBrief>;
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
  ): Promise<NormalizedGitHubEvent & { duplicate: boolean; gauntlet: import('./gauntlet.js').GauntletOutcome[] }>;
  /** Service-level: finishes Gauntlet evaluations and check runs a crash or provider outage left behind. */
  reconcileGauntlet(limit?: number): Promise<import('./gauntlet.js').GauntletOutcome[]>;
  /** The quest's Gauntlet rules and the pull requests judged against it, for anyone who can read the quest. */
  getQuestGauntlet(projectSlug: string, taskId: string, viewerId: string | null): Promise<import('./gauntlet.js').QuestGauntletView>;
  /**
   * Maintainers (task.create) re-check one of the quest's open pull requests without a new push: the latest
   * head is judged against the quest as saved now and the verdict goes to a new GitHub check run. One request
   * per pull request per minute.
   */
  rerunQuestGauntlet(actorId: string, projectSlug: string, taskId: string, pullNumber: number): Promise<import('./gauntlet.js').QuestGauntletView>;
  /** A person's public record: the same rows for every viewer, signed in or not. Unknown people have none. */
  getPublicQuestRecords(username: string): Promise<import('./gauntlet.js').PublicQuestRecord[]>;
  /** The quests a person's claim sits on and that they can still read, open work first, newest claim first; at most 50. */
  listClaimedQuests(userId: string): Promise<import('./gauntlet.js').ClaimedQuest[]>;
  /** Maintainers (task.create): pull requests that passed the Gauntlet on their current head and wait for review, oldest first; at most 100. */
  listReviewQueue(actorId: string, projectSlug: string): Promise<import('./gauntlet.js').ReviewQueueItem[]>;
  /** Maintainers (task.create) set the quest's size class or line budget; null restores the default. */
  setQuestGauntletSettings(
    actorId: string,
    projectSlug: string,
    taskId: string,
    settings: import('@multiplayer/domain').GauntletSettings | null,
  ): Promise<import('./gauntlet.js').QuestGauntletView>;
  searchProjects(userId: string | null, query?: string): Promise<Project[]>;
  getPublicProject(slug: string, userId: string | null): Promise<Project>;
  getProjectBySlug(slug: string, userId: string | null): Promise<Project>;
  signIn(email: string, password: string): Promise<{ token: string; refreshToken: string; user: User }>;
  sessionUser(token: string | null): Promise<User | null>;
  resolveSupabaseActor(identity: SupabaseVerifiedIdentity): Promise<User>;
  completeSupabaseSignIn(input: {
    identity: SupabaseVerifiedIdentity;
    ip?: string | null;
    userAgent?: string | null;
    /** Trusted caller only: provider password update and identity verification succeeded. */
    passwordRecovery?: true;
  }): Promise<AuthSessionResult>;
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
  /**
   * Sends a verification link for the signed-in account's own address.
   *
   * Session-gated rather than address-gated: an address parameter would let anyone
   * mail anyone, and would answer whether an address is registered.
   */
  requestEmailVerification(sessionToken: string): Promise<{ requested: true }>;
  /**
   * Records mailbox proof for the account that requested the link.
   *
   * Deliberately requires a live session for the same account. Proof of the mailbox
   * alone cannot be enough here: an attacker who registered somebody else's
   * address would otherwise only need that person to click the link once, and the
   * squat would become a proven account able to capture their provider sign-in.
   * Requiring both means the same party demonstrated the mailbox and already held
   * the account, which is exactly the claim being recorded — and unlike magic-link
   * proof it does not retire the password, because there is nothing to transfer.
   *
   * Bound to the account rather than to the originating session id. Session identity
   * buys nothing, since anyone holding any session for this account has already won,
   * and requiring it would refuse the ordinary case of opening the link on a second
   * signed-in device. This comment previously said "the same session", which the code
   * has never done.
   */
  completeEmailVerification(input: { token: string; sessionToken: string }): Promise<User>;
  /**
   * Claims the onboarding username for the signed-in account.
   *
   * Takes the session token, not a user id: an id is not a secret, and after a
   * claim transfer the previous holder is precisely the party who knows it.
   */
  claimUsername(sessionToken: string, username: string): Promise<User>;
  listSessions(sessionToken: string): Promise<SessionSummary[]>;
  revokeSession(sessionToken: string, sessionId: string): Promise<void>;
  revokeOtherSessions(sessionToken: string): Promise<{ revoked: number }>;
  /**
   * Trusted caller only (a verified provider webhook): ends the app sessions backed by one Clerk
   * session, or every app session of one Clerk user. Exactly one target. Returns how many it ended.
   */
  revokeExternalSessions(input: { provider: 'clerk'; externalSessionId?: string; userSubject?: string }): Promise<number>;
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
  createProjectWithRepository(
    actorId: string,
    input: {
      project: CreateProjectFields;
      repositoryCandidateId: string;
      orderedMediaIds?: string[];
    },
  ): Promise<{ project: Project; repository: ProjectRepositoryConnection }>;
  followProject(userId: string, projectId: string): Promise<void>;
  unfollowProject(userId: string, projectId: string): Promise<void>;
  isFollowingProject(userId: string, projectId: string): Promise<boolean>;
  joinCommunity(userId: string, projectId: string): Promise<ProjectMember | undefined>;
  inviteToProject(
    actorId: string,
    projectId: string,
    email: string,
    role?: ProjectRole,
  ): Promise<ProjectInvite>;
  acceptInvite(userId: string, token: string): Promise<ProjectInvite>;
  requestBuilder(userId: string, projectId: string): Promise<{ status: 'requested' }>;
  grantBuilder(actorId: string, projectId: string, userId: string): Promise<ProjectMember>;
  sponsorBuilder(actorId: string, projectId: string, userId: string): Promise<ProjectMember>;
  externalUnsponsoredBuilderCount(userId: string): Promise<number>;
  postMessage(
    userId: string,
    channelId: string,
    body: string,
    nonce?: string,
  ): Promise<import('./models.js').Message>;
  createProposal(
    userId: string,
    projectId: string,
    title: string,
    body: string,
    poll?: ProposalPollInput,
  ): Promise<Proposal>;
  updateProposalAnalysis(
    userId: string,
    proposalId: string,
    input: ProposalAnalysisUpdateInput,
  ): Promise<Proposal>;
  openVote(userId: string, proposalId: string): Promise<Proposal>;
  vote(userId: string, proposalId: string, option: string): Promise<void>;
  decideProposal(userId: string, proposalId: string, approved: boolean, approvedOptionKey?: string): Promise<Proposal>;
  listTaskReviewMessages(userId: string, query?: TaskReviewMessageQuery): Promise<TaskReviewMessagePage>;
  listPublishedTaskPlans(projectSlug: string, viewerId: string | null, input?: PublishedTaskPlanRequest): Promise<PublishedTaskPlanPage>;
  listPublishedTaskPlanHeaders(projectSlug: string, viewerId: string | null, input?: PublishedTaskPlanRequest): Promise<PublishedTaskPlanHeaderPage>;
  getPublishedTaskPlanTaskPage(projectSlug: string, publicationId: string, viewerId: string | null, input?: PublishedTaskPlanTaskRequest): Promise<PublishedTaskPlanTaskPage>;
  getTaskPublicationCorrectionDraft(actorId: string, slug: string, input: TaskPublicationCorrectionLookup): Promise<TaskPublicationCorrectionResult | null>;
  createTaskPublicationCorrectionDraft(actorId: string, slug: string, input: CreateTaskPublicationCorrectionInput): Promise<TaskPublicationCorrectionResult>;
  getTaskPublicationDraft(projectSlug: string, proposalId: string, viewerId: string | null): Promise<TaskPublicationDraft | null>;
  saveTaskPublicationDraft(userId: string, projectId: string, input: SaveTaskPublicationDraftInput): Promise<TaskPublicationDraft>;
  submitTaskPublicationDraft(userId: string, projectId: string, input: SubmitTaskPublicationDraftInput): Promise<TaskPublication>;
  submitTaskPublication(userId: string, projectId: string, input: SubmitTaskPublicationInput): Promise<TaskPublication>;
  reviewTaskPublication(userId: string, publicationId: string, expectedReviewStatus?: 'FAILED'): Promise<TaskPublication>;
  getMaintainerReviewBrief(actorId: string, projectSlug: string, publicationId: string): Promise<MaintainerReviewBrief>;
  submitMaintainerReview(actorId: string, projectSlug: string, publicationId: string, input: SubmitMaintainerReviewInput): Promise<TaskPublication>;
  getTaskPublication(projectSlug: string, publicationId: string, viewerId: string | null): Promise<TaskPublication>;
  withdrawTaskPublication(actorId: string, projectSlug: string, input: WithdrawTaskPublicationInput): Promise<TaskPublication>;
  createTask(userId: string, projectId: string, fields: TaskRevisionFields): Promise<Task>;
  /** expectedModelRequirement, when given, must equal the saved model instructions at write time (CONFLICT otherwise). */
  setTaskPlanningRequirements(actorId: string, taskId: string, requirements: TaskPlanningRequirements | null, expectedRevision: number, expectedModelRequirement?: TaskModelRequirement | null): Promise<Task>;
  getTaskPlanningRequirements(actorId: string, taskId: string): Promise<{ task: Task; completeness: TaskPlanningCompleteness }>;
  updateTask(userId: string, taskId: string, fields: TaskRevisionFields, expectedRevision?: number): Promise<Task>;
  supersedeLegacyTask(actorId: string, projectSlug: string, input: SupersedeLegacyTaskInput): Promise<Task>;
  /** Close an open, unclaimed quest without a replacement plan (#145). Planning closure only, never completion. */
  closeQuest(actorId: string, projectSlug: string, input: CloseQuestInput): Promise<Task>;
  claimTask(userId: string, taskId: string, note?: string | null): Promise<Task>;
  releaseTaskClaim(userId: string, taskId: string): Promise<Task | TaskReleaseReceipt>;
  /**
   * Releases the caller's own plain claim, checking the holder and the release in one step.
   * Resolves false, changing nothing, when the caller holds no plain claim on the task.
   */
  releaseOwnTaskClaim(userId: string, taskId: string): Promise<boolean>;
  setTaskModelRequirement(
    userId: string,
    taskId: string,
    requirement: TaskModelRequirement | null,
    expectedRequirement?: TaskModelRequirement | null,
  ): Promise<Task>;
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
  listOwnJamTeams(userId: string, jamId: string): Promise<JamTeam[]>;
  submitJam(userId: string, teamId: string, title: string, demoUrl: string): Promise<JamSubmission>;
  scoreSubmission(
    judgeId: string,
    submissionId: string,
    score: number,
    rubric: string,
  ): Promise<JamScore>;
  jamGallery(jamId: string): Promise<Array<JamSubmission & { averageScore: number }>>;
  inbox(userId: string): Promise<Notification[]>;
  queryInbox(userId: string, query?: InboxQuery): Promise<InboxPage>;
  markNotificationRead(userId: string, notificationId: string, read: boolean): Promise<InboxNotification>;
  archiveNotifications(userId: string, notificationIds: readonly string[]): Promise<InboxNotification[]>;
  createLocalUser(input: CreateLocalUserInput): Promise<User>;
  createRelease(
    userId: string,
    projectId: string,
    input: { title: string; tag: string; body: string },
  ): Promise<Release>;
  listPublicJams(): Promise<JamSummary[]>;
  getJamBySlug(jamSlug: string): Promise<JamDetailView>;
  listActorProjects(userId: string): Promise<Project[]>;
  listActorOrganizations(userId: string): Promise<Array<Pick<Organization, 'id' | 'slug' | 'name'>>>;
  listFollowedPublicProjects(userId: string): Promise<Project[]>;
  listPersonalRunners(userId: string): Promise<RunnerSummary[]>;
  getPublicProfile(username: string, expectedUserId?: string): Promise<PublicProfileView>;
  updateProfile(actorId: string, input: ProfileDetailsPatch, expected?: ProfileDetailsPatch): Promise<PublicProfileView>;
  loadProjectWorkspace(projectSlug: string, viewerId: string | null): Promise<ProjectWorkspaceView>;
  listProjectHome(projectSlug: string, viewerId: string | null): Promise<ProjectHomeView>;
  confirmProjectProgressBaseline(actorId: string, projectSlug: string): Promise<ConfirmProjectProgressBaselineResult>;
  getProjectProgress(projectSlug: string, viewerId: string | null): Promise<ProjectProgress>;
  /**
   * Discovery cards (anonymous progress and cover) for the publicly discoverable projects among
   * `projectIds`, in input order, read together; other ids are omitted. Equivalent to
   * getProjectProgress(slug, null) plus the first listProjectMedia(slug, null) image at position 0.
   */
  listPublicProjectCards(projectIds: string[]): Promise<PublicProjectCard[]>;
  /** The project's long-term roadmap for people, readable by anyone who can view the project. */
  getProjectRoadmap(projectSlug: string, viewerId: string | null): Promise<ProjectRoadmapView>;
  /** Replace (or with roadmap null, remove) the roadmap. Requires project.configure; a stale expectedUpdatedAt is a CONFLICT. */
  updateProjectRoadmap(actorId: string, projectSlug: string, input: UpdateProjectRoadmapInput): Promise<ProjectRoadmapView>;
  listProjectTaskPage(projectSlug: string, viewerId: string | null, input?: TaskPageRequest): Promise<ProjectTaskPage>;
  /**
   * Open tasks of every public project, read as an anonymous visitor (drafts and private
   * projects never appear), at most PUBLIC_QUEST_LIMIT, ordered by project name then creation.
   */
  listPublicQuests(): Promise<PublicQuest[]>;
  listProjectTasks(projectSlug: string, viewerId: string | null): Promise<ProjectTaskListView>;
  getScopedChannelMetadata(slug: string, channelId: string, viewerId: string | null): Promise<ScopedChannelMetadata>;
  setMessageReaction(actorId: string, slug: string, channelId: string, messageId: string, key: MessageReactionKey, active: boolean): Promise<MessageReactionState>;
  readMessageThread(slug:string,threadId:string,viewerId:string|null,query?:MessageThreadQuery):Promise<MessageThreadPage>;
  postThreadReply(actorId:string,slug:string,threadId:string,body:string,nonce:string):Promise<Message>;
  setThreadSubscription(actorId:string,slug:string,threadId:string,active:boolean):Promise<MessageThreadSummary>;
  readChannelHistory(slug: string, channelId: string, viewerId: string | null, query?: ChannelHistoryQuery): Promise<ChannelHistoryPage>;
  advanceChannelRead(actorId: string, slug: string, channelId: string, throughMessageId: string): Promise<ChannelReadState>;
  listChannelUnread(slug: string, viewerId: string | null): Promise<ChannelUnreadList>;
  readChannelConversation(projectSlug: string, channelId: string, viewerId: string | null, query?: ChannelConversationQuery): Promise<ChannelConversationPage>;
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
  getPublicProjectNeedSummaries(query: import('./project-needs.js').PublicProjectNeedSummariesQuery): Promise<import('./project-needs.js').PublicProjectNeedSummary[]>;
  getProjectNeed(slug: string, id: string, viewerId: string | null): Promise<ProjectNeedView>;
  findCreatedProjectNeed(actorId: string, slug: string, requestKey: string): Promise<ProjectNeedView | null>;
  publishProjectNeed(actorId: string, slug: string, input: PublishProjectNeedInput): Promise<{ need: ProjectNeedView; created: boolean }>;
  updateProjectNeed(actorId: string, slug: string, id: string, input: UpdateProjectNeedInput): Promise<ProjectNeedView>;
  setProjectNeedStatus(actorId: string, slug: string, id: string, input: SetProjectNeedStatusInput): Promise<ProjectNeedView>;
  listProjectNeeds(slug: string, viewerId: string | null, query?: ProjectNeedsQuery): Promise<NeedPage<ProjectNeedView>>;
  listPublicProjectNeeds(query?: PublicProjectNeedsQuery): Promise<NeedPage<PublicProjectNeedView>>;

  updateProjectCampaignContent(actorId: string, projectSlug: string, input: UpdateProjectCampaignContentInput): Promise<ProjectCampaignContentView>;
  /** Replace a project's name and tagline (#158): project OWNER/ADMIN or owning-org admin; a changed snapshot is a CONFLICT. */
  updateProjectIdentity(actorId: string, projectSlug: string, input: UpdateProjectIdentityInput): Promise<Project>;
  /** Whether the actor may edit the name and tagline of a project it can see (no platform-admin path). */
  /** Change an existing project's free-text category against the exact saved value (#162). Same editors as the name. */
  updateProjectCategory(actorId: string, projectSlug: string, input: UpdateProjectCategoryInput): Promise<Project>;
  canEditProjectIdentity(actorId: string, projectSlug: string): Promise<boolean>;
  getProjectCampaignContent(
    projectSlug: string,
    viewerId: string | null,
  ): Promise<ProjectCampaignContentView>;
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
