import * as projectNeeds from './project-needs-file.js';
import type { ProjectNeedsQuery, PublicProjectNeedsQuery, PublishProjectNeedInput, UpdateProjectNeedInput, SetProjectNeedStatusInput } from './project-needs.js';
import {
  resolveMessageMentions,
  mentionNotifications,
  messageWithMentions,
} from './message-mentions.js';
import { canReadReplyNotification } from './message-threads.js';
import * as messageThreads from './message-threads-file.js';
import type { MessageThreadQuery } from './message-threads.js';
import * as messageReactions from './message-reactions-file.js';
import type { MessageReactionKey } from './message-reactions.js';
import * as channelHistory from './channel-history-file.js';
import type { ChannelHistoryQuery } from './channel-history.js';
import { appendChannelMessage, insertChannelHistoryMember } from './channel-history-file-state.js';
import { getProjectProgress, confirmProjectProgressBaseline, listPublicProjectCards } from './project-progress.js';
import * as projectRoadmap from './project-roadmap.js';
import type { UpdateProjectRoadmapInput } from './project-roadmap.js';
import type { CreateTaskQuestionInput, RecordTaskQuestionDecisionInput, QuestionPageQuery } from './task-questions.js';
import * as taskQuestions from './task-questions.js';
import * as feedback from './feedback.js';
import { fileFeedbackStore } from './feedback-file.js';
import { feedbackAdapterFromEnv } from './feedback-adapter.js';
import { organizationDetails, updateOrganizationDetails, type OrganizationDetailsPatch } from './organization-details.js';
import { updateProfile, type ProfileDetailsPatch } from './profile-details.js';
import * as channelConversation from './channel-conversation.js';
import type { ChannelConversationQuery } from './channel-conversation.js';
import { withTaskPublicationWrite, taskPublicationPersistence } from './task-publication-file-persistence.js';
import * as taskPlanning from './task-planning-persistence.js';
import type { TaskPlanningRequirements } from './task-planning-requirements.js';
import * as projectMedia from './project-media.js';
import type { CreateStagedProjectMediaInput, ProjectMedia, ProjectMediaSelection, StagedProjectMedia, UpdateProjectMediaInput } from './project-media.js';
import type { CreateTaskPublicationCorrectionInput, TaskPublicationCorrectionLookup } from './task-publication-corrections.js';
import * as publicationCorrections from './task-publication-corrections.js';
import * as taskReviewMessages from './task-review-messages.js';
import type { TaskReviewMessageQuery, TaskReviewMessagePage } from './task-review-messages.js';
import { updateProjectCampaignContent } from './project-campaign-mutation.js';
import * as projectIdentity from './project-identity-file.js';
import type { UpdateProjectIdentityInput } from './project-identity.js';
import type { UpdateProjectCategoryInput } from './project-category.js';
import type { UpdateProjectCampaignContentInput } from './project-campaign-write.js';
import * as taskListPage from './task-list-page.js';
import * as publicationPlans from './task-publication-plans.js';
import type { PublishedTaskPlanRequest, PublishedTaskPlanPage, PublishedTaskPlanHeaderPage, PublishedTaskPlanTaskRequest, PublishedTaskPlanTaskPage } from './task-publication-plans.js';
import * as publicationDrafts from './task-publication-drafts.js';
import { closeQuest, supersedeLegacyTask, requireNotSuperseded, requireTaskTakesPledges, type CloseQuestInput, type SupersedeLegacyTaskInput } from './task-supersession.js';
import { approvedOptionForDecision, decidedStatus } from './proposal-decision.js';
import * as sourceControl from './source-control.js';
import {
  applyFileProjectCreation,
  prepareFileProjectCreation,
  type CreateProjectFields,
} from './project-create.js';
import * as maintainerReview from './task-publication-maintainer-review.js';
import * as taskPublications from './task-publications.js';
import type { SaveTaskPublicationDraftInput, SubmitTaskPublicationDraftInput, TaskPublicationDraft, SubmitTaskPublicationInput, TaskPublicationReviewRecovery, WithdrawTaskPublicationInput } from './task-publication-types.js';
import * as publicationWithdrawal from './task-publication-withdrawal.js';
import type { TaskPublicationReviewAdapter } from './task-publication-review.js';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  assertBuildSlotQuota,
  assertCanViewProject,
  assertCapability,
  assertConcurrentRunQuota,
  assertExternalBuilderQuota,
  assertManifestMatch,
  assertNoWithdrawal,
  assertPersonalRunnerQuota,
  assertProjectRunnerAllowed,
  canEnumerateInSearch,
  canViewProject,
  capabilitiesForOrgRole,
  capabilitiesForProjectRole,
  CAPABILITIES,
  capacityPassExpiry,
  claimLease,
  digestManifest,
  DomainError,
  grantFromPlan,
  hashLeaseToken,
  executionRelevantChanged,
  hashTaskRevision,
  invalidatePledgeOnRevisionChange,
  isActiveBuilderRole,
  issueLeaseToken,
  numericEntitlement,
  normalizeProposalAnalysisUpdate,
  normalizeProposalPoll,
  PROJECT_ROLES,
  resolveEffectiveEntitlements,
  slotConsumesQuota,
  snapshotPollVoters,
  TERMINAL_RUN_STATUSES,
  transitionBuildSlot,
  transitionPledge,
  transitionProposal,
  transitionRun,
  transitionTask,
  treasuryBalance,
  unionCapabilities,
  type Capability,
  type ExecutionManifest,
  type ProjectRole,
  type ProposalAnalysisUpdateInput,
  type ProposalPollInput,
  type RunStatus,
  type TaskRevisionFields,
  GAUNTLET_CHECK_NAME,
  type GauntletSettings,
} from '@multiplayer/domain';
import {
  applyBillingEvent,
  createBillingAdapter,
  type BillingAdapter,
  type BillingEvent,
} from '@multiplayer/billing';
import { createGitHubAdapter, createMockPullRequestGate, gateTriggerFromWebhook, type GitHubAdapter, type NormalizedGitHubEvent, type PullRequestGatePort } from '@multiplayer/github';
import { handleGauntletTrigger, reconcileGauntlet, type GauntletOutcome } from './gauntlet.js';
import * as gauntletFile from './gauntlet-file.js';
import { createInProcessRealtime, type RealtimeTransport } from '@multiplayer/realtime';
import { createMemoryObjectStore, type ObjectStore } from '@multiplayer/storage';
import { createImageGenAdapter, type ImageGenAdapter } from '@multiplayer/image-gen';
import { configuredWebhookSecret, loadConfig } from '@multiplayer/config';
import type { AppContract, MemorySnapshot, TrustedSeeding } from './contract.js';
import * as queries from './app-queries.js';
import * as wave2 from './auth/app-methods.js';
import { isLiveInviteForAccess } from './auth/app-methods.js';
import {
  INVITE_TTL_MS,
  isTransportSafeEmail,
  normalizeEmail,
} from './auth/constants.js';
import { hashToken, randomToken } from './auth/tokens.js';
import {
  createLiveGitHubOAuthProvider,
  createMockEmailAdapter,
  createMockGitHubOAuthProvider,
  type EmailAdapter,
  type GitHubOAuthProvider,
} from './auth/index.js';
import { createId, now } from './ids.js';
import {
  capturePollAnalytics,
  createAnalyticsAdapter,
  type AnalyticsAdapter,
} from './analytics.js';
import type { CreateLocalUserInput, InboxQuery, SeedUserInput } from './query-types.js';
import {
  actionableNotification,
  compareNotificationsNewestFirst,
  normalizeNotificationIds,
  pageNotifications,
} from './notification-triage.js';
import {
  emptyDatabase,
  hydrateDatabase,
  type AgentPledge,
  type AppDatabase,
  type Project,
  type ProposalOption,
  type Task,
  type TaskModelRequirement,
  type TaskReleaseReceipt,
  type User,
} from './models.js';
import { requireClaimablePublicationState, requireClosedPrerequisites, applyTaskClaim, applyTaskClaimRelease, normalizeTaskModelRequirement, requireCurrentTaskModelRequirement } from './task-claims.js';
import { defaultBio, isDefaultBio } from './default-bio.js';
import { CLOSED_TASK_STATUSES, PUBLIC_QUEST_LIMIT, type PublicQuest } from './public-quests.js';

export interface AppAdapters {
  feedback?: feedback.FeedbackAdapter | undefined;
  taskPlanningEvidence?: import('./task-planning-requirements.js').TaskPlanningEvidenceAdapter;
  taskPublicationReview?: TaskPublicationReviewAdapter;
  taskPublicationReviewRecovery?: TaskPublicationReviewRecovery;
  githubConnection: sourceControl.GitHubConnectionAdapter;
  github: GitHubAdapter;
  /** Reads pull requests and publishes the Gauntlet check run. Absent: the Gauntlet does not run. */
  pullRequestGate?: PullRequestGatePort;
  billing: BillingAdapter;
  storage: ObjectStore;
  realtime: RealtimeTransport;
  imageGen: ImageGenAdapter;
  analytics?: AnalyticsAdapter;
  auth: { github: GitHubOAuthProvider; email: EmailAdapter };
}

export function defaultAdapters(): AppAdapters {
  const config = loadConfig();
  const githubWebhookSecret = configuredWebhookSecret(process.env.GITHUB_WEBHOOK_SECRET);
  const billingWebhookSecret = configuredWebhookSecret(process.env.LEMONSQUEEZY_WEBHOOK_SECRET);
  if (config.authEmailMode === 'live') {
    throw new Error('Live email delivery adapter is not configured');
  }
  return {
    feedback: feedbackAdapterFromEnv(),
    github: createGitHubAdapter({ mode: 'mock', ...(githubWebhookSecret ? { webhookSecret: githubWebhookSecret } : {}) }),
    pullRequestGate: createMockPullRequestGate(),
    githubConnection: sourceControl.createDisabledGitHubConnectionAdapter(),
    billing: createBillingAdapter({ mode: 'mock', ...(billingWebhookSecret ? { webhookSecret: billingWebhookSecret } : {}) }),
    storage: createMemoryObjectStore(),
    realtime: createInProcessRealtime(),
    imageGen: createImageGenAdapter({ IMAGE_GENERATION_ENABLED: 'false' }),
    analytics: createAnalyticsAdapter(),
    auth: {
      github:
        config.authGitHubMode === 'live'
          ? createLiveGitHubOAuthProvider({
              clientId: config.githubOAuthClientId,
              clientSecret: config.githubOAuthClientSecret,
            })
          : createMockGitHubOAuthProvider(),
      email: createMockEmailAdapter(),
    },
  };
}

/**
 * Marks the file-backed fixture across bundle copies. `next dev` compiles this package into each
 * route separately, so the runtime cached by one route is not an `instanceof` the class another
 * route imported, and a class check there silently skipped saving. `Symbol.for` is process-wide.
 */
const FILE_BACKED_APP = Symbol.for('@multiplayer/server/file-backed-app');

export function isFileBackedApp(app: unknown): app is MultiplayerApp {
  return typeof app === 'object' && app !== null && (app as Record<symbol, unknown>)[FILE_BACKED_APP] === true;
}

export class MultiplayerApp implements AppContract, MemorySnapshot, TrustedSeeding {
  readonly [FILE_BACKED_APP] = true;
  createTaskQuestion(actor: string, slug: string, input: CreateTaskQuestionInput) {
    return taskQuestions.createTaskQuestion(this, actor, slug, input);
  }
  getTaskQuestion(slug: string, id: string, actor: string | null) {
    return taskQuestions.getTaskQuestion(this, slug, id, actor);
  }
  listTaskQuestions(slug: string, taskId: string, actor: string | null, query?: QuestionPageQuery) {
    return taskQuestions.listTaskQuestions(this, slug, taskId, actor, query);
  }
  recordTaskQuestionDecision(
    actor: string,
    slug: string,
    id: string,
    input: RecordTaskQuestionDecisionInput,
  ) {
    return taskQuestions.recordTaskQuestionDecision(this, actor, slug, id, input);
  }
  listTaskQuestionDecisions(
    slug: string,
    id: string,
    actor: string | null,
    query?: QuestionPageQuery,
  ) {
    return taskQuestions.listTaskQuestionDecisions(this, slug, id, actor, query);
  }

  feedbackAvailable(): boolean { return this.adapters.feedback !== undefined; }
  submitFeedback(input: feedback.FeedbackInput, context: feedback.FeedbackContext) { return feedback.submitFeedback(fileFeedbackStore(this), this.adapters.feedback, input, context); }
  getFeedbackStatus(nonce: string) { return feedback.getFeedbackStatus(fileFeedbackStore(this), this.adapters.feedback, nonce); }
  async createStagedProjectMedia(actorId: string, input: CreateStagedProjectMediaInput): Promise<StagedProjectMedia> { return projectMedia.createStagedProjectMedia(this, actorId, input); }
  async listStagedProjectMedia(actorId: string): Promise<StagedProjectMedia[]> { return projectMedia.listStagedProjectMedia(this, actorId); }
  async listProjectMedia(slug: string, viewerId: string | null): Promise<ProjectMedia[]> { return projectMedia.listProjectMedia(this, slug, viewerId); }
  async readProjectMedia(id: string, viewerId: string | null): Promise<{ media: ProjectMedia; bytes: Uint8Array } | null> { return projectMedia.readProjectMedia(this, id, viewerId); }
  async deleteStagedProjectMedia(actorId: string, id: string): Promise<void> { return projectMedia.deleteStagedProjectMedia(this, actorId, id); }
  async updateStagedProjectMediaDetails(actorId: string, selections: ProjectMediaSelection[]): Promise<StagedProjectMedia[]> { return projectMedia.updateStagedProjectMediaDetails(this, actorId, selections); }
  async updateProjectMedia(actorId: string, slug: string, input: UpdateProjectMediaInput): Promise<ProjectMedia[]> { return projectMedia.updateProjectMedia(this, actorId, slug, input); }

  readonly db: AppDatabase;
  readonly adapters: AppAdapters;

  constructor(db: AppDatabase = emptyDatabase(), adapters: AppAdapters = defaultAdapters()) {
    this.db = hydrateDatabase(db);
    this.adapters = adapters;
  }

  async snapshot(): Promise<AppDatabase> {
    return structuredClone(this.db);
  }

  beginGitHubRepositoryConnection(actorId: string, projectSlug?: string | null, purpose?: sourceControl.GitHubConnectionPurpose) {
    return sourceControl.beginGitHubRepositoryConnection(this, actorId, projectSlug, purpose);
  }

  completeGitHubRepositoryConnection(actorId: string, input: { state: string; code: string; signal?: AbortSignal }) {
    return sourceControl.completeGitHubRepositoryConnection(this, actorId, input);
  }

  cancelGitHubRepositoryConnection(actorId: string, state: string) {
    return sourceControl.cancelGitHubRepositoryConnection(this, actorId, state);
  }

  getSourceControlIdentity(actorId: string) {
    return sourceControl.getSourceControlIdentity(this, actorId);
  }

  listGitHubRepositoryCandidates(actorId: string, projectSlug?: string | null) {
    return sourceControl.listGitHubRepositoryCandidates(this, actorId, projectSlug);
  }

  verifyGitHubRepositoryCandidate(actorId: string, candidateId: string) {
    return sourceControl.verifyGitHubRepositoryCandidate(this, actorId, candidateId);
  }

  connectGitHubRepository(actorId: string, input: { projectSlug: string; candidateId: string }) {
    return sourceControl.connectGitHubRepository(this, actorId, input);
  }

  getProjectRepositoryConnection(projectSlug: string, viewerId: string | null) {
    return sourceControl.getProjectRepositoryConnection(this, projectSlug, viewerId);
  }

  createProjectWithRepository(
    actorId: string,
    input: {
      project: CreateProjectFields;
      repositoryCandidateId: string;
      orderedMediaIds?: string[];
    },
  ) {
    return sourceControl.createProjectWithRepository(this, actorId, input);
  }

  private user(userId: string): User {
    const user = this.db.users.find((item) => item.id === userId);
    if (!user) throw new DomainError('NOT_FOUND', 'User not found');
    return user;
  }

  private project(projectId: string): Project {
    const project = this.db.projects.find((item) => item.id === projectId);
    if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
    return project;
  }

  private projectBySlug(slug: string): Project {
    const project = this.db.projects.find((item) => item.slug === slug);
    if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
    return project;
  }

  private access(project: Project) {
    return {
      visibility: project.visibility,
      status: project.status,
      ownerUserId: project.ownerUserId,
      organizationId: project.organizationId,
      memberUserIds: new Set(
        this.db.projectMembers.filter((m) => m.projectId === project.id).map((m) => m.userId),
      ),
      inviteeUserIds: new Set(
        this.db.projectInvites
          .filter((invite) => invite.projectId === project.id && isLiveInviteForAccess(invite))
          .map(
            (invite) =>
              this.db.users.find((user) => user.email.toLowerCase() === invite.email.toLowerCase())?.id,
          )
          .filter((id): id is string => Boolean(id)),
      ),
    };
  }

  async viewer(userId: string | null) {
    const user = userId ? this.db.users.find((item) => item.id === userId) : undefined;
    return { userId, isPlatformAdmin: user?.isPlatformAdmin === true };
  }

  async capabilitiesFor(userId: string, project: Project): Promise<Set<Capability>> {
    const member = this.db.projectMembers.find((m) => m.projectId === project.id && m.userId === userId);
    const sets = [];
    if (member) sets.push(capabilitiesForProjectRole(member.role));
    if (project.organizationId) {
      const orgMember = this.db.organizationMembers.find(
        (m) => m.organizationId === project.organizationId && m.userId === userId,
      );
      if (orgMember) sets.push(capabilitiesForOrgRole(orgMember.role));
    }
    return unionCapabilities(...sets);
  }

  async requireView(userId: string | null, project: Project): Promise<void> {
    assertCanViewProject(this.access(project), await this.viewer(userId));
  }

  requireCap(userId: string, cap: Capability): Promise<void>;
  requireCap(userId: string, project: Project, cap: Capability): Promise<void>;
  async requireCap(userId: string, projectOrCap: Project | Capability, cap?: Capability): Promise<void> {
    if (typeof projectOrCap === 'string') {
      assertCapability(this.platformCapabilities(userId), projectOrCap);
      return;
    }
    await this.requireView(userId, projectOrCap);
    assertCapability(await this.capabilitiesFor(userId, projectOrCap), cap as Capability);
  }

  private platformCapabilities(userId: string): Set<Capability> {
    const user = this.user(userId);
    const caps = new Set<Capability>();
    if (user.isPlatformAdmin) {
      for (const capability of CAPABILITIES) caps.add(capability);
    }
    if (user.isJamHost) {
      caps.add('jam.host');
    }
    return caps;
  }

  async userEntitlements(userId: string, at = now()) {
    return resolveEffectiveEntitlements(
      this.db.grants.filter((g) => g.subjectType === 'user' && g.subjectId === userId),
      at,
    );
  }

  async projectEntitlements(projectId: string, at = now()) {
    const project = this.project(projectId);
    const liveJam = this.db.jamTeams.some((team) => {
      if (team.projectId !== projectId) return false;
      const jam = this.db.jams.find((item) => item.id === team.jamId);
      return Boolean(jam && jam.startsAt <= at && jam.endsAt >= at);
    });
    return resolveEffectiveEntitlements(
      this.db.grants.filter((g) => {
        const onProject = g.subjectType === 'project' && g.subjectId === projectId;
        const onOrg = Boolean(
          project.organizationId &&
            g.subjectType === 'organization' &&
            g.subjectId === project.organizationId,
        );
        if (!onProject && !onOrg) return false;
        if (g.source === 'build_jam' && !liveJam) return false;
        return true;
      }),
      at,
    );
  }

  async canViewOrganization(orgId: string, userId: string | null): Promise<boolean> {
    const viewer = await this.viewer(userId);
    if (viewer.isPlatformAdmin) return true;
    if (
      userId &&
      this.db.organizationMembers.some((member) => member.organizationId === orgId && member.userId === userId)
    ) {
      return true;
    }
    return this.db.projects.some(
      (project) => project.organizationId === orgId && canViewProject(this.access(project), viewer),
    );
  }

  async getOrganization(slug: string, userId: string | null) {
    const org = this.db.organizations.find((item) => item.slug === slug);
    if (!org || !await this.canViewOrganization(org.id, userId)) {
      throw new DomainError('NOT_FOUND', 'Organization not found');
    }
    return organizationDetails(org);
  }

  updateOrganizationDetails(actorId: string, slug: string, input: OrganizationDetailsPatch, expected?: OrganizationDetailsPatch) {
    return updateOrganizationDetails(this, actorId, slug, input, expected);
  }

  async listOrganizationProjects(orgId: string, userId: string | null) {
    const viewer = await this.viewer(userId);
    return this.db.projects
      .filter(
        (project) =>
          project.organizationId === orgId && canEnumerateInSearch(this.access(project), viewer),
      )
      .map((project) => ({ ...project }));
  }

  async getScopedTask(projectSlug: string, taskId: string, userId: string | null) {
    const project = await this.getPublicProject(projectSlug, userId);
    const task = this.db.tasks.find((item) => item.id === taskId && item.projectId === project.id);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    await taskPublications.requireTaskPublicationVisible(this, project, task, userId);
    return { project, task };
  }

  async getScopedRun(projectSlug: string, runId: string, userId: string | null) {
    const project = await this.getPublicProject(projectSlug, userId);
    const run = this.db.runs.find((item) => item.id === runId && item.projectId === project.id);
    if (!run) throw new DomainError('NOT_FOUND', 'Run not found');
    return { project, run };
  }

  async getScopedProposal(projectSlug: string, proposalId: string, userId: string | null) {
    const project = await this.getPublicProject(projectSlug, userId);
    const proposal = this.db.proposals.find((item) => item.id === proposalId && item.projectId === project.id);
    if (!proposal) throw new DomainError('NOT_FOUND', 'Proposal not found');
    await taskPublications.requireProposalPublicationVisible(this, project, proposal, userId);
    return { project, proposal };
  }

  async getScopedBuildSlot(projectSlug: string, slotId: string, userId: string | null) {
    const project = await this.getPublicProject(projectSlug, userId);
    const slot = this.db.buildSlots.find((item) => item.id === slotId && item.projectId === project.id);
    if (!slot) throw new DomainError('NOT_FOUND', 'Build slot not found');
    return { project, slot };
  }

  async applyBillingWebhook(signature: string, rawBody: string): Promise<BillingEvent & { duplicate: boolean }> {
    if (!this.adapters.billing.verifyWebhook(signature, rawBody)) {
      throw new DomainError('UNAUTHORIZED', 'forged billing webhook');
    }
    const event = this.adapters.billing.mapWebhook(rawBody);
    const seen = new Set(
      this.db.webhookDeliveries.filter((item) => item.source === 'billing').map((item) => item.id),
    );
    const applied = applyBillingEvent(this.db.grants, event, now(), seen);
    if (applied.duplicate) {
      return { ...event, duplicate: true };
    }
    this.db.webhookDeliveries.push({ id: event.deliveryId, source: 'billing', receivedAt: now() });
    this.db.grants = applied.grants;
    return { ...event, duplicate: false };
  }

  async applyGitHubWebhook(
    signature: string,
    eventName: string,
    rawBody: string,
    deliveryId: string,
  ): Promise<NormalizedGitHubEvent & { duplicate: boolean; gauntlet: GauntletOutcome[] }> {
    if (!this.adapters.github.verifyWebhook(signature, rawBody)) {
      throw new DomainError('UNAUTHORIZED', 'forged github webhook');
    }
    if (!deliveryId) {
      throw new DomainError('INVALID_INPUT', 'GitHub delivery id is required');
    }
    const payload = JSON.parse(rawBody) as Record<string, unknown>;
    const event = this.adapters.github.normalizeWebhook(eventName, payload, deliveryId);
    const existing = this.db.webhookDeliveries.find(
      (item) => item.source === 'github' && item.id === event.deliveryId,
    );
    if (existing) {
      return { ...event, duplicate: true, gauntlet: [] };
    }
    this.db.webhookDeliveries.push({ id: event.deliveryId, source: 'github', receivedAt: now() });
    const trigger = gateTriggerFromWebhook(eventName, payload, GAUNTLET_CHECK_NAME);
    const gate = this.adapters.pullRequestGate;
    const gauntlet = trigger && gate ? await handleGauntletTrigger(gauntletFile.fileGauntletStore(this), gate, trigger, loadConfig().appUrl) : [];
    return { ...event, duplicate: false, gauntlet };
  }

  async reconcileGauntlet(limit = 25): Promise<GauntletOutcome[]> {
    const gate = this.adapters.pullRequestGate;
    return gate ? reconcileGauntlet(gauntletFile.fileGauntletStore(this), gate, loadConfig().appUrl, limit) : [];
  }

  getPublicQuestRecords(username: string) {
    return gauntletFile.publicQuestRecords(this, username);
  }

  listClaimedQuests(userId: string) {
    return gauntletFile.claimedQuests(this, userId);
  }

  listReviewQueue(actorId: string, projectSlug: string) {
    return gauntletFile.reviewQueue(this, actorId, projectSlug);
  }

  getQuestGauntlet(projectSlug: string, taskId: string, viewerId: string | null) {
    return gauntletFile.getQuestGauntlet(this, projectSlug, taskId, viewerId);
  }

  setQuestGauntletSettings(actorId: string, projectSlug: string, taskId: string, settings: GauntletSettings | null) {
    return gauntletFile.setQuestGauntletSettings(this, actorId, projectSlug, taskId, settings);
  }

  rerunQuestGauntlet(actorId: string, projectSlug: string, taskId: string, pullNumber: number) {
    return gauntletFile.rerunQuestGauntlet(this, actorId, projectSlug, taskId, pullNumber);
  }

  async searchProjects(userId: string | null, query = '') {
    const q = query.trim().toLowerCase();
    const viewer = await this.viewer(userId);
    return this.db.projects
      .filter((project) => {
        if (!canEnumerateInSearch(this.access(project), viewer)) return false;
        if (!q) return true;
        return `${project.name} ${project.tagline} ${project.slug}`.toLowerCase().includes(q);
      })
      .map((project) => ({ ...project }));
  }

  async getPublicProject(slug: string, userId: string | null) {
    const project = this.projectBySlug(slug);
    await this.requireView(userId, project);
    return { ...project };
  }

  async getProjectBySlug(slug: string, userId: string | null) {
    return await this.getPublicProject(slug, userId);
  }

  async signIn(email: string, password: string) {
    return wave2.signIn(this, email, password);
  }

  async sessionUser(token: string | null) {
    return wave2.sessionUser(this, token);
  }

  async resolveSupabaseActor(identity: import('./auth/supabase-provider.js').SupabaseVerifiedIdentity) {
    return wave2.resolveSupabaseActor(this, identity);
  }

  async completeSupabaseSignIn(input: {
    identity: import('./auth/supabase-provider.js').SupabaseVerifiedIdentity;
    passwordRecovery?: true;
    ip?: string | null;
    userAgent?: string | null;
  }) {
    return wave2.completeSupabaseSignIn(this, input);
  }

  beginGitHubOAuth(input: { redirectTo?: string | null; reauthSessionToken?: string | null }) {
    return wave2.beginGitHubOAuth(this, input);
  }
  completeGitHubOAuth(input: {
    state: string;
    code: string;
    ip?: string | null;
    userAgent?: string | null;
  }) {
    return wave2.completeGitHubOAuth(this, input);
  }
  beginMagicLink(input: {
    email: string;
    redirectTo?: string | null;
    reauthSessionToken?: string | null;
  }) {
    return wave2.beginMagicLink(this, input);
  }
  requestEmailVerification(sessionToken: string) {
    return wave2.requestEmailVerification(this, sessionToken);
  }

  completeEmailVerification(input: { token: string; sessionToken: string }) {
    return wave2.completeEmailVerification(this, input);
  }

  completeMagicLink(input: { token: string; ip?: string | null; userAgent?: string | null }) {
    return wave2.completeMagicLink(this, input);
  }
  async claimUsername(sessionToken: string, username: string) {
    const at = now();
    const session = this.db.sessions.find(
      (item) => item.token === hashToken(sessionToken) && item.revokedAt == null && item.expiresAt > at,
    );
    const user = session ? this.db.users.find((item) => item.id === session.userId) : undefined;
    const parkedProfile =
      user != null &&
      user.usernameClaimedAt == null &&
      user.displayName === user.username &&
      isDefaultBio(user.bio, user.username);
    const claimed = await wave2.claimUsername(this, sessionToken, username);
    if (!parkedProfile || !user) return claimed;
    // Account transfer intentionally parks the old handle so nobody else can
    // steal it. Once the recovered owner chooses a new handle, retire the last
    // public copies of that parked value without touching ordinary custom text.
    user.displayName = claimed.username;
    user.bio = defaultBio(claimed.username);
    return { ...claimed, displayName: user.displayName, bio: user.bio };
  }
  listSessions(sessionToken: string) {
    return wave2.listSessions(this, sessionToken);
  }
  revokeSession(sessionToken: string, sessionId: string) {
    return wave2.revokeSession(this, sessionToken, sessionId);
  }
  revokeOtherSessions(sessionToken: string) {
    return wave2.revokeOtherSessions(this, sessionToken);
  }

  revokeExternalSessions(input: { provider: 'clerk'; externalSessionId?: string; userSubject?: string }) {
    return wave2.revokeExternalSessions(this, input);
  }
  signOut(sessionToken: string) {
    return wave2.signOut(this, sessionToken);
  }
  refreshSession(refreshToken: string) {
    return wave2.refreshSession(this, refreshToken);
  }
  reauthenticate(sessionToken: string, password: string) {
    return wave2.reauthenticate(this, sessionToken, password);
  }
  requireRecentReauth(sessionToken: string) {
    return wave2.requireRecentReauth(this, sessionToken);
  }
  revokeInvite(actorId: string, inviteId: string) {
    return wave2.revokeInvite(this, actorId, inviteId);
  }
  createProjectJoinLink(actorId: string, projectId: string, input?: { expiresInMs?: number }) {
    return wave2.createProjectJoinLink(this, actorId, projectId, input);
  }
  revokeProjectJoinLink(actorId: string, projectId: string, linkId: string) {
    return wave2.revokeProjectJoinLink(this, actorId, projectId, linkId);
  }
  listProjectJoinLinks(actorId: string, projectId: string) {
    return wave2.listProjectJoinLinks(this, actorId, projectId);
  }
  joinProjectByLink(userId: string, token: string) {
    return wave2.joinProjectByLink(this, userId, token);
  }
  requestToJoin(userId: string, projectId: string, input?: { message?: string; linkToken?: string }) {
    return wave2.requestToJoin(this, userId, projectId, input);
  }
  listJoinRequests(actorId: string, projectId: string) {
    return wave2.listJoinRequests(this, actorId, projectId);
  }
  approveJoinRequest(sessionToken: string, requestId: string) {
    return wave2.approveJoinRequest(this, sessionToken, requestId);
  }
  denyJoinRequest(sessionToken: string, requestId: string) {
    return wave2.denyJoinRequest(this, sessionToken, requestId);
  }
  setMemberRole(sessionToken: string, projectId: string, userId: string, role: ProjectRole) {
    return wave2.setMemberRole(this, sessionToken, projectId, userId, role);
  }
  removeMember(sessionToken: string, projectId: string, userId: string) {
    return wave2.removeMember(this, sessionToken, projectId, userId);
  }

  async createOrganization(userId: string, input: { name: string; slug: string }) {
    this.user(userId);
    if (this.db.organizations.some((org) => org.slug === input.slug)) {
      throw new DomainError('CONFLICT', 'Organization slug taken');
    }
    const org = {
      id: createId('org'),
      description: '',
      websiteUrl: null,
      slug: input.slug,
      name: input.name,
      billingAccountId: createId('bill'),
      createdAt: now(),
    };
    this.db.organizations.push(org);
    this.db.organizationMembers.push({ organizationId: org.id, userId, role: 'ORG_OWNER' });
    this.db.creditAccounts.push({
      id: createId('cred'),
      ownerType: 'organization',
      ownerId: org.id,
      balanceMicro: 0,
    });
    this.audit(userId, 'organization.create', 'organization', org.id);
    return { ...org };
  }

  async createSeedProject(userId: string, input: CreateProjectFields) {
    const prepared = await prepareFileProjectCreation(this, userId, input);
    return applyFileProjectCreation(this, userId, input, prepared);
  }

  async followProject(userId: string, projectId: string) {
    const project = this.project(projectId);
    if (project.visibility !== 'PUBLIC') await this.requireView(userId, project);
    if (!this.db.projectFollows.some((f) => f.projectId === projectId && f.userId === userId)) {
      this.db.projectFollows.push({ projectId, userId });
    }
  }

  async unfollowProject(userId: string, projectId: string) {
    const project = this.project(projectId);
    if (project.visibility !== 'PUBLIC') await this.requireView(userId, project);
    this.db.projectFollows = this.db.projectFollows.filter(
      (follow) => follow.projectId !== projectId || follow.userId !== userId,
    );
  }

  async isFollowingProject(userId: string, projectId: string): Promise<boolean> {
    const project = this.project(projectId);
    if (project.visibility !== 'PUBLIC') await this.requireView(userId, project);
    return this.db.projectFollows.some(
      (follow) => follow.projectId === projectId && follow.userId === userId,
    );
  }

  async joinCommunity(userId: string, projectId: string) {
    const project = this.db.projects.find((item) => item.id === projectId);
    if (
      !project ||
      project.archivedAt != null ||
      project.status !== 'ACTIVE'
    ) {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
    if (project.visibility === 'PRIVATE') {
      const invited = this.db.projectInvites.some((invite) => {
        const user = this.user(userId);
        return (
          invite.projectId === projectId &&
          invite.email.toLowerCase() === user.email.toLowerCase() &&
          isLiveInviteForAccess(invite)
        );
      });
      if (!invited && project.ownerUserId !== userId) {
        throw new DomainError('NOT_FOUND', 'Not found');
      }
    } else if (project.visibility === 'UNLISTED') {
      await this.requireView(userId, project);
    }
    if (!this.db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId)) {
      insertChannelHistoryMember(this.db, {
        projectId,
        userId,
        role: 'MEMBER',
        sponsored: false,
        createdAt: now(),
      });
    }
    this.terminalizePendingJoinRequest(projectId, userId, userId);
    const member = this.db.projectMembers.find(
      (item) => item.projectId === projectId && item.userId === userId,
    );
    return member ? { ...member } : undefined;
  }

  async inviteToProject(actorId: string, projectId: string, email: string, role: ProjectRole = 'MEMBER') {
    const project = this.project(projectId);
    await this.requireCap(actorId, project, 'project.invite');
    if (project.archivedAt != null || project.status === 'ARCHIVED') {
      throw new DomainError('INVALID_STATE', 'Archived projects cannot be invited to');
    }
    if (role === 'OWNER') {
      throw new DomainError('INVALID_STATE', 'Cannot invite as owner');
    }
    if (!(PROJECT_ROLES as readonly string[]).includes(role)) {
      throw new DomainError('INVALID_STATE', 'Invalid project role');
    }
    if (isActiveBuilderRole(role)) {
      await this.requireCap(actorId, project, 'project.manage_roles');
    }
    if (role === 'SPONSOR') {
      await this.requireCap(actorId, project, 'treasury.manage');
    }
    const normalizedEmail = normalizeEmail(email);
    if (!isTransportSafeEmail(normalizedEmail)) {
      throw new DomainError('INVALID_INPUT', 'Invalid invite email');
    }
    const createdAt = now();
    const token = randomToken('invtok');
    const invite = {
      id: createId('inv'),
      projectId,
      email: normalizedEmail,
      role,
      tokenHash: hashToken(token),
      createdAt,
      createdByUserId: actorId,
      expiresAt: createdAt + INVITE_TTL_MS,
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
    };
    this.db.projectInvites.push(invite);
    const invited = this.db.users.find((user) => user.email.toLowerCase() === invite.email);
    if (invited) {
      this.notify(invited.id, 'Project invitation', `You were invited to ${project.name}. Joining is free.`);
    }
    const { tokenHash: _tokenHash, ...publicInvite } = invite;
    return { ...publicInvite, token };
  }

  async acceptInvite(userId: string, token: string) {
    const invite = this.db.projectInvites.find((item) => item.tokenHash === hashToken(token));
    const user = this.user(userId);
    if (
      !invite ||
      // Legacy OWNER-role invites (persisted before the creation guard) must
      // never mint an owner.
      invite.role === 'OWNER' ||
      !isLiveInviteForAccess(invite) ||
      user.email.toLowerCase() !== invite.email.toLowerCase()
    ) {
      throw new DomainError('NOT_FOUND', 'Invite not found');
    }
    const inviteProject = this.db.projects.find((project) => project.id === invite.projectId);
    if (
      !inviteProject ||
      inviteProject.archivedAt != null ||
      inviteProject.status !== 'ACTIVE'
    ) {
      throw new DomainError('NOT_FOUND', 'Invite not found');
    }
    if (!this.db.projectMembers.some((m) => m.projectId === invite.projectId && m.userId === userId)) {
      if (inviteProject.ownerUserId !== userId && isActiveBuilderRole(invite.role)) {
        assertExternalBuilderQuota({
          unsponsoredExternalBuilderCount: await this.externalUnsponsoredBuilderCount(userId),
          effective: await this.userEntitlements(userId),
          sponsored: false,
        });
      }
      insertChannelHistoryMember(this.db, {
        projectId: invite.projectId,
        userId,
        role: invite.role,
        sponsored: false,
        createdAt: now(),
      });
    }
    invite.acceptedAt = now();
    invite.acceptedByUserId = userId;
    this.terminalizePendingJoinRequest(invite.projectId, userId, userId);
    const { tokenHash: _tokenHash, ...publicInvite } = invite;
    return { ...publicInvite, token };
  }

  private terminalizePendingJoinRequest(
    projectId: string,
    userId: string,
    decidedByUserId: string,
  ): void {
    const pending = this.db.joinRequests.find(
      (request) =>
        request.projectId === projectId && request.userId === userId && request.status === 'PENDING',
    );
    if (!pending) return;
    pending.status = 'APPROVED';
    pending.decidedAt = now();
    pending.decidedByUserId = decidedByUserId;
  }

  async requestBuilder(userId: string, projectId: string) {
    await this.requireView(userId, this.project(projectId));
    await this.joinCommunity(userId, projectId);
    wave2.requestBuilderAccessTransition(this, userId, projectId);
    return { status: 'requested' as const };
  }

  async grantBuilder(actorId: string, projectId: string, userId: string) {
    return this.grantBuilderWithSponsorship(actorId, projectId, userId, false);
  }

  private async grantBuilderWithSponsorship(
    actorId: string,
    projectId: string,
    userId: string,
    sponsored: boolean,
  ) {
    const project = this.project(projectId);
    await this.requireCap(actorId, project, 'project.manage_roles');
    if (sponsored) await this.requireCap(actorId, project, 'billing.manage');
    if (project.archivedAt != null || project.status !== 'ACTIVE') {
      throw new DomainError('INVALID_STATE', 'Project must be active to grant Builder access');
    }
    if (project.ownerUserId === userId) {
      throw new DomainError('INVALID_STATE', 'Cannot change the owner role');
    }
    if (!this.db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId)) {
      await this.joinCommunity(userId, projectId);
    }
    const member = this.db.projectMembers.find((m) => m.projectId === projectId && m.userId === userId);
    if (!member) throw new DomainError('NOT_FOUND', 'Member not found');
    const alreadyConsumesTargetSlot =
      isActiveBuilderRole(member.role) && member.sponsored === sponsored;
    if (project.ownerUserId !== userId && !sponsored && !alreadyConsumesTargetSlot) {
      const unsponsored = await this.externalUnsponsoredBuilderCount(userId);
      assertExternalBuilderQuota({
        unsponsoredExternalBuilderCount: unsponsored,
        effective: await this.userEntitlements(userId),
        sponsored: false,
      });
    } else if (sponsored && !alreadyConsumesTargetSlot) {
      const sponsoredUsed = this.db.projectMembers.filter(
        (m) => m.projectId === projectId && m.sponsored && isActiveBuilderRole(m.role),
      ).length;
      const max = numericEntitlement(
        await this.projectEntitlements(projectId),
        'sponsored_builder_slots',
        0,
      );
      if (sponsoredUsed >= max) {
        throw new DomainError('QUOTA_EXCEEDED', 'No sponsored builder slots remaining', {
          used: sponsoredUsed,
          max,
        });
      }
    }
    const grantsBuilderAccess = !isActiveBuilderRole(member.role);
    member.role = 'BUILDER';
    member.sponsored = sponsored;
    if (grantsBuilderAccess) {
      wave2.completeBuilderAccessTransition(this, actorId, projectId, userId);
    }
    return { ...member };
  }

  async sponsorBuilder(actorId: string, projectId: string, userId: string) {
    return this.grantBuilderWithSponsorship(actorId, projectId, userId, true);
  }

  async externalUnsponsoredBuilderCount(userId: string): Promise<number> {
    return this.db.projectMembers.filter((m) => {
      if (m.userId !== userId) return false;
      if (m.sponsored) return false;
      if (!isActiveBuilderRole(m.role)) return false;
      const project = this.project(m.projectId);
      return project.ownerUserId !== userId;
    }).length;
  }

  async postMessage(userId: string, channelId: string, body: string, nonce = createId('nce')) {
    return withTaskPublicationWrite(this, async () => {
      const channel = this.db.channels.find((item) => item.id === channelId);
      if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
      const project = this.project(channel.projectId);
      await this.requireCap(userId, project, 'channel.write');
      const existing = this.db.messages.find((m) => m.nonce === nonce && m.channelId === channelId);
      if (existing) {
        if (existing.threadRootId || existing.authorUserId !== userId)
          throw new DomainError('CONFLICT', 'Message nonce already used', {
            kind: 'THREAD_NONCE_SCOPE',
          });
        return messageWithMentions(this.db, existing);
      }
      const message = {
        threadRootId: null,
        id: createId('msg'),
        projectId: project.id,
        channelId,
        authorUserId: userId,
        authorType: 'HUMAN' as const,
        body,
        createdAt: now(),
        deletedAt: null,
        nonce,
      };
      const mentions = resolveMessageMentions(this.db, message);
      const notifications = mentionNotifications(this.db, message, mentions);
      const staged = {
        ...this.db,
        messageMentions: [...this.db.messageMentions, mentions],
        notifications: [...this.db.notifications, ...notifications],
        messages: [...this.db.messages],
        projectMessageCounters: this.db.projectMessageCounters.map((c) => ({ ...c })),
        messageArrivalPositions: [...this.db.messageArrivalPositions],
      };
      appendChannelMessage(staged, message);
      await taskPublicationPersistence(this)(staged, () => {
        this.db.messageMentions = staged.messageMentions;
        this.db.notifications.push(...notifications);
        this.db.messages = staged.messages;
        this.db.projectMessageCounters = staged.projectMessageCounters;
        this.db.messageArrivalPositions = staged.messageArrivalPositions;
      });
      void this.adapters.realtime.publish(
        `project:${project.id}`,
        'message.created',
        messageWithMentions(this.db, message),
      );
      return messageWithMentions(this.db, message);
    });
  }
  async createProposal(
    userId: string,
    projectId: string,
    title: string,
    body: string,
    poll?: ProposalPollInput,
  ) {
    const project = this.project(projectId);
    await this.requireCap(userId, project, 'proposal.create');
    const normalized = normalizeProposalPoll(poll);
    const proposal = {
      id: createId('prp'),
      projectId,
      authorUserId: userId,
      title,
      body,
      status: 'DISCUSSION' as const,
      revision: 1,
      pollMode: 'SNAPSHOT_WEIGHTED' as const,
      pollPolicy: normalized.policy,
      advisory: normalized.advisory,
      voteOpenedAt: null,
      voteSnapshot: [],
      approvedOptionKey: null,
      createdAt: now(),
    };
    this.db.proposals.push(proposal);
    this.db.proposalOptions.push(
      ...normalized.options.map<ProposalOption>((option, sortOrder) => ({
        id: createId('opt'),
        proposalId: proposal.id,
        key: option.key,
        label: option.label,
        explanation: option.explanation,
        estimatedTokenMin: option.estimatedTokens?.min ?? null,
        estimatedTokenMax: option.estimatedTokens?.max ?? null,
        estimateBasis: option.estimatedTokens?.basis ?? null,
        estimateProvenance: option.estimatedTokens?.provenance ?? null,
        estimatedDeveloperMinutesMin: option.estimatedDeveloperMinutes?.min ?? null,
        estimatedDeveloperMinutesMax: option.estimatedDeveloperMinutes?.max ?? null,
        developerEstimateBasis: option.estimatedDeveloperMinutes?.basis ?? null,
        developerEstimateProvenance: option.estimatedDeveloperMinutes?.provenance ?? null,
        risks: option.risks,
        sortOrder,
      })),
    );
    await capturePollAnalytics(this.adapters.analytics, {
      event: 'proposal created',
      distinctId: userId,
      properties: {
        project_id: proposal.projectId,
        proposal_id: proposal.id,
        poll_mode: proposal.pollMode,
        option_count: normalized.options.length,
      },
    });
    return proposal;
  }

  async updateProposalAnalysis(
    userId: string,
    proposalId: string,
    input: ProposalAnalysisUpdateInput,
  ) {
    const proposal = this.db.proposals.find((item) => item.id === proposalId);
    if (!proposal) throw new DomainError('NOT_FOUND', 'Proposal not found');
    const project = this.project(proposal.projectId);
    await this.requireCap(
      userId,
      project,
      proposal.authorUserId === userId ? 'proposal.create' : 'proposal.decide',
    );
    taskPublications.requireEditablePublicationProposal(this.db, proposalId);
    if (proposal.status !== 'DISCUSSION' || proposal.voteOpenedAt !== null) {
      throw new DomainError('INVALID_STATE', 'Proposal analysis is frozen after voting opens');
    }
    if (input.expectedRevision !== proposal.revision) {
      throw new DomainError('CONFLICT', 'Proposal revision changed', {
        expectedRevision: input.expectedRevision,
        currentRevision: proposal.revision,
      });
    }

    const storedOptions = this.db.proposalOptions
      .filter((option) => option.proposalId === proposalId)
      .sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id));
    const normalized = normalizeProposalAnalysisUpdate(
      input,
      storedOptions.map((option) => option.key),
    );

    for (const [index, option] of storedOptions.entries()) {
      const update = normalized.options[index]!;
      option.estimatedTokenMin = update.estimatedTokens?.min ?? null;
      option.estimatedTokenMax = update.estimatedTokens?.max ?? null;
      option.estimateBasis = update.estimatedTokens?.basis ?? null;
      option.estimateProvenance = update.estimatedTokens?.provenance ?? null;
      option.estimatedDeveloperMinutesMin = update.estimatedDeveloperMinutes?.min ?? null;
      option.estimatedDeveloperMinutesMax = update.estimatedDeveloperMinutes?.max ?? null;
      option.developerEstimateBasis = update.estimatedDeveloperMinutes?.basis ?? null;
      option.developerEstimateProvenance = update.estimatedDeveloperMinutes?.provenance ?? null;
      option.risks = update.risks;
    }
    proposal.advisory = normalized.advisory;
    proposal.revision += 1;
    return proposal;
  }

  async openVote(userId: string, proposalId: string) {
    const proposal = this.db.proposals.find((item) => item.id === proposalId);
    if (!proposal) throw new DomainError('NOT_FOUND', 'Proposal not found');
    const project = this.project(proposal.projectId);
    await this.requireCap(userId, project, 'proposal.open_vote');
    await taskPublications.requirePublicationReadyForVote(this, proposal);
    if (
      proposal.status === 'VOTING' &&
      (proposal.pollMode === 'LEGACY_EQUAL' || proposal.voteOpenedAt !== null)
    ) {
      return proposal;
    }
    if (proposal.status !== 'VOTING') proposal.status = transitionProposal(proposal.status, 'VOTING');
    if (proposal.pollMode === 'LEGACY_EQUAL') proposal.pollMode = 'SNAPSHOT_WEIGHTED';
    const members = this.db.projectMembers.filter((member) => member.projectId === project.id);
    const openedAt = Math.max(now(), ...members.map((member) => member.createdAt));
    const voters = await Promise.all(
      members.map(async (member) => ({
        userId: member.userId,
        role: member.role,
        memberSince: member.createdAt,
        eligible: (await this.capabilitiesFor(member.userId, project)).has('channel.write'),
      })),
    );
    proposal.voteOpenedAt = openedAt;
    proposal.voteSnapshot = snapshotPollVoters(voters, proposal.pollPolicy, openedAt);
    await capturePollAnalytics(this.adapters.analytics, {
      event: 'poll opened',
      distinctId: userId,
      properties: {
        project_id: proposal.projectId,
        proposal_id: proposal.id,
        poll_mode: proposal.pollMode,
      },
    });
    return proposal;
  }

  async vote(userId: string, proposalId: string, option: string) {
    const proposal = this.db.proposals.find((item) => item.id === proposalId);
    if (!proposal) throw new DomainError('NOT_FOUND', 'Proposal not found');
    await this.requireCap(userId, this.project(proposal.projectId), 'channel.write');
    if (proposal.status !== 'VOTING') throw new DomainError('INVALID_STATE', 'Proposal is not voting');
    if (!this.db.proposalOptions.some((item) => item.proposalId === proposalId && item.key === option)) {
      throw new DomainError('INVALID_INPUT', 'Unknown poll option', { option });
    }
    if (
      proposal.pollMode === 'SNAPSHOT_WEIGHTED' &&
      !proposal.voteSnapshot.some((snapshot) => snapshot.userId === userId)
    ) {
      throw new DomainError('FORBIDDEN', 'Viewer is not eligible in this poll snapshot');
    }
    this.db.proposalVotes = this.db.proposalVotes.filter(
      (vote) => !(vote.proposalId === proposalId && vote.userId === userId),
    );
    this.db.proposalVotes.push({ proposalId, userId, option });
    await capturePollAnalytics(this.adapters.analytics, {
      event: 'poll vote cast',
      distinctId: userId,
      properties: {
        project_id: proposal.projectId,
        proposal_id: proposal.id,
        poll_mode: proposal.pollMode,
      },
    });
  }

  async decideProposal(userId: string, proposalId: string, approved: boolean, approvedOptionKey?: string) {
    const proposal = this.db.proposals.find((item) => item.id === proposalId);
    if (!proposal) throw new DomainError('NOT_FOUND', 'Proposal not found');
    await this.requireCap(userId, this.project(proposal.projectId), 'proposal.decide');
    const selected = approvedOptionForDecision(approved, approvedOptionKey, this.db.proposalOptions.filter((option) => option.proposalId === proposal.id));
    taskPublications.decideTaskPublication(this, proposal, approved, approvedOptionKey);
    const linked = taskPublications.publicationForProposal(this.db, proposal.id);
    if (linked && proposal.status === (approved ? 'DECIDED_APPROVED' : 'DECIDED_REJECTED')) return proposal;
    const next = decidedStatus(proposal.status, approved, Boolean(linked));
    if (next === 'CANCELLED' && proposal.status === 'CANCELLED') return proposal; // a retried decline
    proposal.status = transitionProposal(proposal.status, next);
    proposal.approvedOptionKey = selected;
    await capturePollAnalytics(this.adapters.analytics, {
      event: 'proposal decided',
      distinctId: userId,
      properties: {
        project_id: proposal.projectId,
        proposal_id: proposal.id,
        poll_mode: proposal.pollMode,
        decision_state: proposal.status,
      },
    });
    return proposal;
  }

  listTaskReviewMessages(userId: string, query: TaskReviewMessageQuery = {}): Promise<TaskReviewMessagePage> {
    return taskReviewMessages.listTaskReviewMessages(this, userId, query);
  }
  listPublishedTaskPlanHeaders(projectSlug: string, viewerId: string | null, input: PublishedTaskPlanRequest = {}): Promise<PublishedTaskPlanHeaderPage> {
    return publicationPlans.listPublishedTaskPlanHeaders(this, projectSlug, viewerId, input);
  }
  getPublishedTaskPlanTaskPage(projectSlug: string, publicationId: string, viewerId: string | null, input: PublishedTaskPlanTaskRequest = {}): Promise<PublishedTaskPlanTaskPage> {
    return publicationPlans.getPublishedTaskPlanTaskPage(this, projectSlug, publicationId, viewerId, input);
  }
  listPublishedTaskPlans(projectSlug: string, viewerId: string | null, input: PublishedTaskPlanRequest = {}): Promise<PublishedTaskPlanPage> {
    return publicationPlans.listPublishedTaskPlans(this, projectSlug, viewerId, input);
  }
  getTaskPublicationCorrectionDraft(actorId: string, slug: string, input: TaskPublicationCorrectionLookup) {
    return publicationCorrections.getTaskPublicationCorrectionDraft(this, actorId, slug, input);
  }
  createTaskPublicationCorrectionDraft(actorId: string, slug: string, input: CreateTaskPublicationCorrectionInput) {
    return publicationCorrections.createTaskPublicationCorrectionDraft(this, actorId, slug, input);
  }
  getTaskPublicationDraft(projectSlug: string, proposalId: string, viewerId: string | null): Promise<TaskPublicationDraft | null> {
    return publicationDrafts.getTaskPublicationDraft(this, projectSlug, proposalId, viewerId);
  }
  saveTaskPublicationDraft(userId: string, projectId: string, input: SaveTaskPublicationDraftInput) {
    return withTaskPublicationWrite(this, () => publicationDrafts.saveTaskPublicationDraft(this, userId, projectId, input));
  }
  submitTaskPublicationDraft(userId: string, projectId: string, input: SubmitTaskPublicationDraftInput) {
    return withTaskPublicationWrite(this, () => publicationDrafts.submitTaskPublicationDraft(this, userId, projectId, input));
  }

  submitTaskPublication(userId: string, projectId: string, input: SubmitTaskPublicationInput) {
    return withTaskPublicationWrite(this, () => taskPublications.submitTaskPublication(this, userId, projectId, input));
  }

  reviewTaskPublication(userId: string, publicationId: string, expectedReviewStatus?: 'FAILED') {
    return taskPublications.reviewTaskPublication(this, userId, publicationId, undefined, expectedReviewStatus);
  }

  getMaintainerReviewBrief(actorId: string, projectSlug: string, publicationId: string) {
    return maintainerReview.getMaintainerReviewBrief(this, actorId, projectSlug, publicationId);
  }

  withdrawTaskPublication(actorId: string, projectSlug: string, input: WithdrawTaskPublicationInput) {
    return withTaskPublicationWrite(this, () => publicationWithdrawal.withdrawTaskPublication(this, actorId, projectSlug, input));
  }

  submitMaintainerReview(actorId: string, projectSlug: string, publicationId: string, input: maintainerReview.SubmitMaintainerReviewInput) {
    return maintainerReview.submitMaintainerReview(this, actorId, projectSlug, publicationId, input);
  }

  getTaskPublication(projectSlug: string, publicationId: string, viewerId: string | null) {
    return taskPublications.getTaskPublication(this, projectSlug, publicationId, viewerId);
  }

  async createTask(userId: string, projectId: string, fields: TaskRevisionFields) {
    return withTaskPublicationWrite(this, async () => {
      const project = this.project(projectId);
      await this.requireCap(userId, project, 'task.create');
      const revisionId = createId('trev');
      const revisionHash = await hashTaskRevision(fields);
      const task: Task = {
        id: createId('tsk'),
        projectId,
        title: fields.title,
        status: 'READY' as const,
        revision: 1,
        revisionId,
        revisionHash,
        fields,
        claim: null,
        modelRequirement: null,
        createdAt: now(),
      };
      this.db.tasks.push(task);
      taskPublications.registerDraftTask(this.db, task);
      return task;
    });
  }

  supersedeLegacyTask(actorId: string, projectSlug: string, input: SupersedeLegacyTaskInput): Promise<Task> {
    return supersedeLegacyTask(this, actorId, projectSlug, input);
  }

  closeQuest(actorId: string, projectSlug: string, input: CloseQuestInput): Promise<Task> {
    return closeQuest(this, actorId, projectSlug, input);
  }

  setTaskPlanningRequirements(actorId: string, taskId: string, requirements: TaskPlanningRequirements | null, expectedRevision: number, expectedModelRequirement?: TaskModelRequirement | null) {
    return taskPlanning.setTaskPlanningRequirements(this, actorId, taskId, requirements, expectedRevision, expectedModelRequirement);
  }
  getTaskPlanningRequirements(actorId: string, taskId: string) {
    return taskPlanning.getTaskPlanningRequirements(this, actorId, taskId);
  }

  async updateTask(userId: string, taskId: string, fields: TaskRevisionFields, expectedRevision?: number) {
    return withTaskPublicationWrite(this, async () => {
      const task = this.db.tasks.find((item) => item.id === taskId);
      if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
      await this.requireCap(userId, this.project(task.projectId), 'task.create');
      const nextHash = await hashTaskRevision(fields);
      // Compare after the awaited hash, immediately before the synchronous mutation.
      if (expectedRevision !== undefined && expectedRevision !== task.revision) {
        throw new DomainError('CONFLICT', 'The task changed. Reload its saved revision before editing.');
      }
      requireNotSuperseded(task);
      // A published quest saved with unchanged (normalized) content keeps its revision: nothing to stamp or invalidate.
      if (taskPublications.requireEditableTaskText(this.db, task, fields) && !executionRelevantChanged(task.fields, fields)) return task;
      task.revision += 1;
      task.revisionId = createId('trev');
      task.revisionHash = nextHash;
      task.fields = fields;
      task.title = fields.title;
      for (const pledge of this.db.pledges.filter((item) => item.taskId === taskId)) {
        const next = invalidatePledgeOnRevisionChange(pledge.status, pledge.taskRevisionHash, nextHash);
        if (next === 'INVALIDATED') {
          pledge.status = next;
          for (const lease of this.db.leases.filter((item) => item.pledgeId === pledge.id && item.claimedAt === null)) {
            lease.revokedAt = now();
          }
        }
      }
      return task;
    });
  }

  private canReadTask(userId: string, task: Task): boolean {
    return canViewProject(this.access(this.project(task.projectId)), {
      userId,
      isPlatformAdmin: this.db.users.find((user) => user.id === userId)?.isPlatformAdmin === true,
    });
  }

  async claimTask(userId: string, taskId: string, note?: string | null): Promise<Task> {
    const task = this.db.tasks.find((item) => item.id === taskId);
    if (!task || !this.canReadTask(userId, task)) throw new DomainError('NOT_FOUND', 'Task not found');
    await taskPublications.requireTaskPublicationVisible(this, this.project(task.projectId), task, userId);
    const member = this.db.projectMembers.find((item) => item.projectId === task.projectId && item.userId === userId);
    if (!member || !capabilitiesForProjectRole(member.role).has('channel.write')) {
      throw new DomainError('FORBIDDEN', 'Project membership with channel.write is required');
    }
    requireClaimablePublicationState(taskPublications.publicationEntry(this.db, task).state);
    if (task.status === 'CLAIMED' && task.claim?.userId === userId) return task; // a retried claim
    requireClosedPrerequisites(taskPublications.openPrerequisites(this.db, task));
    return applyTaskClaim(task, userId, note, now());
  }

  async releaseTaskClaim(userId: string, taskId: string): Promise<Task | TaskReleaseReceipt> {
    const task = this.db.tasks.find((item) => item.id === taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const canRead = this.canReadTask(userId, task);
    if (!canRead && task.claim?.userId !== userId) {
      throw new DomainError('NOT_FOUND', 'Task not found');
    }
    if (task.status !== 'CLAIMED' || !task.claim) {
      throw new DomainError('INVALID_STATE', 'Task is not claimed');
    }
    if (task.claim?.userId !== userId) {
      const member = this.db.projectMembers.find((item) => item.projectId === task.projectId && item.userId === userId);
      if (!member || !capabilitiesForProjectRole(member.role).has('task.create')) {
        throw new DomainError('FORBIDDEN', 'Project task.create capability is required');
      }
    }
    const taskRuns = this.db.runs.filter((run) => run.taskId === taskId);
    if (taskRuns.some((run) => !TERMINAL_RUN_STATUSES.includes(run.status)) ||
        this.db.leases.some((lease) => taskRuns.some((run) => run.id === lease.runId) &&
          lease.claimedAt === null && lease.revokedAt === null && lease.expiresAt > now())) {
      throw new DomainError('INVALID_STATE', 'Task has active execution or an unused executable lease');
    }
    applyTaskClaimRelease(task);
    return canRead ? task : { id: task.id, status: task.status, claim: null, released: true };
  }

  async releaseOwnTaskClaim(userId: string, taskId: string): Promise<boolean> {
    const task = this.db.tasks.find((item) => item.id === taskId);
    if (!task || task.status !== 'CLAIMED' || task.claim?.userId !== userId) return false;
    // No await runs between this check and the release's write, so nothing can claim in between.
    await this.releaseTaskClaim(userId, taskId);
    return true;
  }

  async setTaskModelRequirement(userId: string, taskId: string, requirement: TaskModelRequirement | null, expectedRequirement?: TaskModelRequirement | null): Promise<Task> {
    return withTaskPublicationWrite(this, async () => {
      const task = this.db.tasks.find((item) => item.id === taskId);
      if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
      await this.requireCap(userId, this.project(task.projectId), 'task.create');
      const member = this.db.projectMembers.find((item) => item.projectId === task.projectId && item.userId === userId);
      if (!member || !capabilitiesForProjectRole(member.role).has('task.create')) {
        throw new DomainError('FORBIDDEN', 'Project task.create capability is required');
      }
      requireNotSuperseded(task);
      taskPublications.requireEditableTaskPublication(this.db, taskId);
      requireCurrentTaskModelRequirement(task.modelRequirement, expectedRequirement);
      task.modelRequirement = normalizeTaskModelRequirement(requirement);
      return task;
    });
  }

  async activateBuildSlot(userId: string, projectId: string, title: string, taskId: string | null = null) {
    const project = this.project(projectId);
    await this.requireCap(userId, project, 'task.assign');
    const consuming = this.db.buildSlots.filter(
      (slot) => slot.projectId === projectId && slotConsumesQuota(slot.status),
    ).length;
    assertBuildSlotQuota({
      activeQuotaConsumingSlots: consuming,
      effective: await this.projectEntitlements(projectId),
    });
    const slot = {
      id: createId('slt'),
      projectId,
      title,
      status: transitionBuildSlot('QUEUED', 'ACTIVE'),
      taskId,
      createdAt: now(),
    };
    this.db.buildSlots.push(slot);
    return slot;
  }

  async applyCapacityPass(actorId: string, projectId: string) {
    const project = this.project(projectId);
    await this.requireCap(actorId, project, 'billing.manage');
    const at = now();
    this.db.grants.push(
      ...grantFromPlan({
        id: createId('grn'),
        source: 'capacity_pass',
        planKey: 'capacity_pass',
        subjectType: 'project',
        subjectId: projectId,
        startsAt: at,
        expiresAt: capacityPassExpiry(at),
      }),
    );
    this.audit(actorId, 'capacity_pass.apply', 'project', projectId);
  }

  async applyPlan(
    actorUserId: string,
    subjectType: 'user' | 'project' | 'organization',
    subjectId: string,
    planKey: 'builder_plus' | 'project_boost' | 'project_scale',
  ) {
    if (subjectType === 'user') {
      if (actorUserId !== subjectId && !this.user(actorUserId).isPlatformAdmin) {
        throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'plan.apply' });
      }
    } else if (subjectType === 'organization') {
      const member = this.db.organizationMembers.find(
        (item) => item.organizationId === subjectId && item.userId === actorUserId,
      );
      const caps = new Set<Capability>();
      if (member) {
        for (const capability of capabilitiesForOrgRole(member.role)) caps.add(capability);
      }
      if (this.user(actorUserId).isPlatformAdmin) {
        for (const capability of CAPABILITIES) caps.add(capability);
      }
      assertCapability(caps, 'plan.apply');
    } else {
      await this.requireCap(actorUserId, this.project(subjectId), 'plan.apply');
    }
    const source = subjectType === 'user' ? 'personal_plan' : subjectType === 'organization' ? 'organization' : 'project_plan';
    this.db.grants.push(
      ...grantFromPlan({
        id: createId('grn'),
        source,
        planKey,
        subjectType,
        subjectId,
        startsAt: 0,
        expiresAt: null,
      }),
    );
  }

  async pairRunner(
    userId: string,
    input: { name: string; ownership: 'PERSONAL' | 'PROJECT'; projectId?: string; publicKey: string },
  ) {
    if (input.ownership === 'PROJECT') {
      if (!input.projectId) throw new DomainError('INVALID_INPUT', 'Project runner needs a project');
      const project = this.project(input.projectId);
      await this.requireCap(userId, project, 'runner.register_project');
      assertProjectRunnerAllowed(await this.projectEntitlements(project.id));
    } else {
      const registeredPersonalRunners = this.db.runners.filter(
        (runner) =>
          runner.ownership === 'PERSONAL' &&
          runner.ownerUserId === userId &&
          runner.status !== 'REVOKED',
      ).length;
      assertPersonalRunnerQuota({
        registeredPersonalRunners,
        effective: await this.userEntitlements(userId),
      });
    }
    const runner = {
      id: createId('runr'),
      ownership: input.ownership,
      ownerUserId: input.ownership === 'PERSONAL' ? userId : null,
      projectId: input.projectId ?? null,
      name: input.name,
      status: 'ONLINE' as const,
      publicKey: input.publicKey,
      pairingCodeHash: null,
      createdAt: now(),
    };
    this.db.runners.push(runner);
    return runner;
  }

  async revokeRunner(actorId: string, runnerId: string) {
    const runner = this.db.runners.find((item) => item.id === runnerId);
    if (!runner) throw new DomainError('NOT_FOUND', 'Runner not found');
    if (runner.ownerUserId !== actorId && runner.projectId) {
      await this.requireCap(actorId, this.project(runner.projectId), 'runner.register_project');
    }
    runner.status = 'REVOKED';
    return runner;
  }

  async offerPledge(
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
  ) {
    const task = this.db.tasks.find((item) => item.id === input.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const project = this.project(task.projectId);
    await this.requireCap(userId, project, 'run.start');
    requireTaskTakesPledges(task);
    const runner = this.db.runners.find((item) => item.id === input.runnerId);
    if (!runner) throw new DomainError('NOT_FOUND', 'Runner not found');
    if (runner.status === 'REVOKED') throw new DomainError('FORBIDDEN', 'Runner revoked');
    const pledge: AgentPledge = {
      id: createId('plg'),
      projectId: project.id,
      taskId: task.id,
      taskRevisionHash: task.revisionHash,
      runnerId: runner.id,
      contributorId: userId,
      adapter: input.adapter,
      capabilityLabel: input.capabilityLabel,
      maxDurationMs: input.maxDurationMs,
      maxAttempts: input.maxAttempts,
      autoStart: input.autoStart,
      workspaceWrite: input.workspaceWrite,
      networkPolicy: input.networkPolicy,
      status: 'OFFERED',
      signature: input.signature,
      expiresAt: now() + 7 * 24 * 3600_000,
      createdAt: now(),
    };
    this.db.pledges.push(pledge);
    this.notifyMaintainers(project.id, `${this.user(userId).displayName} offered a runner pledge`);
    return pledge;
  }

  async acceptPledge(actorId: string, pledgeId: string) {
    const pledge = this.db.pledges.find((item) => item.id === pledgeId);
    if (!pledge) throw new DomainError('NOT_FOUND', 'Pledge not found');
    const project = this.project(pledge.projectId);
    await this.requireCap(actorId, project, 'task.accept_pledge');
    const task = this.db.tasks.find((item) => item.id === pledge.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    requireTaskTakesPledges(task);
    if (pledge.taskRevisionHash !== task.revisionHash) {
      pledge.status = invalidatePledgeOnRevisionChange(pledge.status, pledge.taskRevisionHash, task.revisionHash);
      throw new DomainError('INVALID_STATE', 'Pledge is bound to a different task revision', {
        reason: 'task_changed',
      });
    }
    pledge.status = transitionPledge(pledge.status, 'ACCEPTED');
    const consuming = this.db.buildSlots.filter(
      (slot) => slot.projectId === project.id && slotConsumesQuota(slot.status),
    ).length;
    assertBuildSlotQuota({
      activeQuotaConsumingSlots: consuming,
      effective: await this.projectEntitlements(project.id),
    });
    if (!this.db.buildSlots.some((slot) => slot.taskId === task.id && slotConsumesQuota(slot.status))) {
      await this.activateBuildSlot(actorId, project.id, task.title, task.id);
    }
    const manifest: ExecutionManifest = {
      version: 1,
      taskId: task.id,
      taskRevisionId: task.revisionId,
      taskRevisionHash: task.revisionHash,
      projectId: project.id,
      repositoryIdentity: task.fields.repositoryId,
      baseSha: task.fields.baseSha,
      allowedPaths: task.fields.allowedPaths,
      prohibitedPaths: task.fields.prohibitedPaths,
      requiredTests: task.fields.requiredCommands,
      permittedCommandPolicy: ['pnpm', 'cargo', 'git'],
      networkPolicy: pledge.networkPolicy,
      secretRefs: [],
      maxWallClockMs: pledge.maxDurationMs,
      maxAttempts: pledge.maxAttempts,
      checkpointIntervalMs: 600_000,
      expectedArtifacts: ['draft_pr'],
      authorizingUserId: actorId,
      acceptedPledgeId: pledge.id,
      createdAt: now(),
    };
    const digest = await digestManifest(manifest);
    const manifestRow = { id: createId('man'), digest, manifest };
    this.db.manifests.push(manifestRow);
    const run = {
      id: createId('run'),
      projectId: project.id,
      taskId: task.id,
      pledgeId: pledge.id,
      runnerId: pledge.runnerId,
      status: 'QUEUED' as import('@multiplayer/domain').RunStatus,
      branch: null,
      pullRequestId: null,
      checkpoint: null,
      createdAt: now(),
    };
    this.db.runs.push(run);
    const issued = await issueLeaseToken();
    const lease = {
      id: createId('lse'),
      pledgeId: pledge.id,
      runId: run.id,
      runnerId: pledge.runnerId,
      manifestId: manifestRow.id,
      manifestDigest: digest,
      tokenHash: issued.tokenHash,
      expiresAt: now() + 15 * 60_000,
      claimedAt: null,
      revokedAt: null,
    };
    this.db.leases.push(lease);
    pledge.status = transitionPledge(pledge.status, 'LEASED');
    run.status = transitionRun(run.status, 'LEASED');
    this.audit(actorId, 'pledge.accept', 'pledge', pledge.id);
    return { pledge, run, lease, token: issued.token, manifest: manifestRow };
  }

  async claimLease(runnerId: string, token: string, presentedDigest: string) {
    const tokenHash = await hashLeaseToken(token);
    const lease = this.db.leases.find((item) => item.tokenHash === tokenHash && item.runnerId === runnerId);
    if (!lease) throw new DomainError('NOT_FOUND', 'Lease not found');
    const runner = this.db.runners.find((item) => item.id === runnerId);
    if (!runner || runner.status === 'REVOKED') {
      throw new DomainError('FORBIDDEN', 'Revoked runner cannot claim work');
    }
    assertManifestMatch(lease.manifestDigest, presentedDigest);
    const run = this.db.runs.find((item) => item.id === lease.runId);
    // Concurrent-run quota is enforced at claimLease, not markRunRunning.
    // The in-flight slot is reserved synchronously before await claimLease so
    // parallel claims cannot all pass the check against a stale count.
    let reserved = false;
    let previousStatus: RunStatus | undefined;
    if (run && !isInFlightRun(run.status)) {
      const activeRuns = this.db.runs.filter(
        (item) => item.projectId === run.projectId && isInFlightRun(item.status),
      ).length;
      assertConcurrentRunQuota({
        activeRuns,
        effective: await this.projectEntitlements(run.projectId),
      });
      previousStatus = run.status;
      run.status = transitionRun(run.status, 'STARTING');
      reserved = true;
    }
    try {
      const claimed = await claimLease(lease, token, now());
      Object.assign(lease, claimed);
    } catch (error) {
      if (run && reserved && previousStatus !== undefined) {
        run.status = previousStatus;
      }
      throw error;
    }
    const pledge = this.db.pledges.find((item) => item.id === lease.pledgeId);
    if (pledge) pledge.status = transitionPledge(pledge.status, 'RUNNING');
    return { lease, run };
  }

  private async requireRunLease(runId: string, token?: string) {
    if (!token) throw new DomainError('FORBIDDEN', 'Lease token required');
    const tokenHash = await hashLeaseToken(token);
    const lease = this.db.leases.find((item) => item.runId === runId && item.tokenHash === tokenHash);
    const runner = lease && this.db.runners.find((item) => item.id === lease.runnerId);
    if (!lease || !lease.claimedAt || lease.revokedAt || lease.expiresAt <= now() || !runner || runner.status === 'REVOKED') {
      throw new DomainError('FORBIDDEN', 'Lease token required');
    }
    return this.requireRun(runId);
  }

  async appendRunEvent(runId: string, type: string, body: string, leaseToken?: string) {
    await this.requireRunLease(runId, leaseToken);
    return this.appendAuthorizedRunEvent(runId, type, body);
  }

  private async appendAuthorizedRunEvent(runId: string, type: string, body: string) {
    const run = this.db.runs.find((item) => item.id === runId);
    if (!run) throw new DomainError('NOT_FOUND', 'Run not found');
    const seq = this.db.runEvents.filter((event) => event.runId === runId).length + 1;
    const event = { id: createId('evt'), runId, seq, type, body, createdAt: now() };
    this.db.runEvents.push(event);
    void this.adapters.realtime.publish(`run:${runId}`, type, event);
    return event;
  }

  async markRunRunning(runId: string, leaseToken?: string) {
    const run = await this.requireRunLease(runId, leaseToken);
    run.status = transitionRun(run.status, 'RUNNING');
    return run;
  }

  async checkpointRun(runId: string, checkpoint: string, leaseToken?: string) {
    const run = await this.requireRunLease(runId, leaseToken);
    run.checkpoint = checkpoint;
    await this.appendAuthorizedRunEvent(runId, 'checkpoint', checkpoint);
    return run;
  }

  async blockProviderLimit(runId: string, summary: string, leaseToken?: string) {
    const run = await this.requireRunLease(runId, leaseToken);
    run.status = transitionRun(run.status, 'BLOCKED_PROVIDER_LIMIT');
    await this.appendAuthorizedRunEvent(runId, 'provider_limit', summary);
    return run;
  }

  async completeSimulatedRun(runId: string, leaseToken?: string) {
    const run = await this.requireRunLease(runId, leaseToken);
    const task = this.db.tasks.find((item) => item.id === run.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const project = this.project(run.projectId);
    run.branch = `agent/${task.id.slice(0, 8)}`;
    await this.appendAuthorizedRunEvent(runId, 'git.branch', run.branch);
    await this.appendAuthorizedRunEvent(runId, 'tests', 'simulated tests passed');
    const pr = await this.adapters.github.createDraftPullRequest({
      repositoryId: task.fields.repositoryId ?? project.id,
      repositoryName: `${project.slug}/repo`,
      base: 'main',
      head: run.branch,
      title: task.title,
      body: 'Draft PR from local runner. Auto-merge is disabled.',
      taskId: task.id,
      runId,
    });
    run.pullRequestId = pr.id;
    this.db.pullRequests.push({
      id: pr.id,
      projectId: project.id,
      number: pr.number,
      title: pr.title,
      draft: true,
      state: pr.state,
      htmlUrl: pr.htmlUrl,
    });
    run.status = transitionRun(run.status, 'COMPLETED');
    const pledge = this.db.pledges.find((item) => item.id === run.pledgeId);
    if (pledge) pledge.status = transitionPledge(pledge.status, 'COMPLETED');
    if (task.status === 'READY') task.status = transitionTask(task.status, 'CLAIMED');
    if (task.status === 'CLAIMED') task.status = transitionTask(task.status, 'IN_PROGRESS');
    if (task.status === 'BLOCKED') task.status = transitionTask(task.status, 'IN_PROGRESS');
    if (task.status === 'IN_PROGRESS') task.status = transitionTask(task.status, 'IN_REVIEW');
    await this.appendAuthorizedRunEvent(runId, 'pr.draft', pr.htmlUrl);
    this.notify(run.pledgeId ? this.db.pledges.find((p) => p.id === run.pledgeId)?.contributorId ?? '' : '', 'Draft PR opened', pr.htmlUrl);
    return { run, pullRequest: pr };
  }

  async getScopedPull(projectSlug: string, pullNumber: string, userId: string | null) {
    const project = await this.getPublicProject(projectSlug, userId);
    const pull = this.db.pullRequests.find(
      (item) => String(item.number) === pullNumber && item.projectId === project.id,
    );
    if (!pull) throw new DomainError('NOT_FOUND', 'Pull request not found');
    return { project, pull };
  }

  async reviewPullRequest(userId: string, projectId: string, pullRequestId: string, approved: boolean) {
    const project = this.project(projectId);
    await this.requireCap(userId, project, 'pr.review');
    const pr = this.db.pullRequests.find((item) => item.id === pullRequestId && item.projectId === projectId);
    if (!pr) throw new DomainError('NOT_FOUND', 'Pull request not found');
    pr.state = approved ? 'approved' : 'changes_requested';
    const run = this.db.runs.find((item) => item.pullRequestId === pullRequestId && item.projectId === projectId);
    if (run && approved) {
      const task = this.db.tasks.find((item) => item.id === run.taskId && item.projectId === projectId);
      if (task && task.status === 'IN_REVIEW') task.status = transitionTask(task.status, 'DONE');
    }
    this.audit(userId, approved ? 'pr.approve' : 'pr.changes_requested', 'pull_request', pr.id);
    return pr;
  }

  async cancelRun(userId: string, runId: string) {
    const run = this.requireRun(runId);
    await this.requireCap(userId, this.project(run.projectId), 'run.cancel');
    if (run.status === 'CANCELLED') return run;
    run.status = transitionRun(run.status, 'CANCELLED');
    await this.appendAuthorizedRunEvent(runId, 'cancelled', `cancelled by ${userId}`);
    return run;
  }

  async creditTreasury(actorId: string, projectId: string, amountMicro: number, reason: string) {
    const project = this.project(projectId);
    await this.requireCap(actorId, project, 'treasury.manage');
    assertNoWithdrawal(reason);
    const account = this.db.creditAccounts.find(
      (item) => item.ownerType === 'project' && item.ownerId === projectId,
    );
    if (!account) throw new DomainError('NOT_FOUND', 'Treasury not found');
    const priorEntries = this.db.ledger.filter((item) => item.accountId === account.id);
    const derivedBefore = treasuryBalance(priorEntries);
    if (account.balanceMicro !== derivedBefore) {
      throw new DomainError('INVALID_STATE', 'Treasury ledger/balance mismatch');
    }
    const entry = {
      id: createId('led'),
      accountId: account.id,
      amountMicro,
      reason,
      createdAt: now(),
      actorUserId: actorId,
    };
    this.db.ledger.push(entry);
    account.balanceMicro = treasuryBalance(
      this.db.ledger.filter((item) => item.accountId === account.id),
    );
    return account;
  }

  async createJam(actorId: string, input: { slug: string; name: string; description: string; startsAt: number; endsAt: number }) {
    await this.requireCap(actorId, 'jam.host');
    if (this.db.jams.some((jam) => jam.slug === input.slug)) {
      throw new DomainError('CONFLICT', 'Jam slug taken');
    }
    const jam = {
      id: createId('jam'),
      slug: input.slug,
      name: input.name,
      description: input.description,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      sponsorUserId: actorId,
    };
    this.db.jams.push(jam);
    return jam;
  }

  async addJamTrack(actorId: string, jamId: string, name: string) {
    const jam = this.db.jams.find((item) => item.id === jamId);
    if (!jam) throw new DomainError('NOT_FOUND', 'Jam not found');
    await this.requireCap(actorId, 'jam.host');
    if (jam.sponsorUserId !== actorId && !this.user(actorId).isPlatformAdmin) {
      throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'jam.host' });
    }
    const track = { id: createId('trk'), jamId, name };
    this.db.jamTracks.push(track);
    return track;
  }

  async registerJamTeam(userId: string, jamId: string, name: string, projectId: string) {
    const jam = this.db.jams.find((item) => item.id === jamId);
    if (!jam) throw new DomainError('NOT_FOUND', 'Jam not found');
    await this.requireView(userId, this.project(projectId));
    const existing = this.db.jamTeams
      .filter((item) => item.jamId === jamId && item.projectId === projectId && item.name === name)
      .sort((left, right) => left.id.localeCompare(right.id))[0];
    if (existing) return existing;
    const team = { id: createId('team'), jamId, name, projectId };
    this.db.jamTeams.push(team);
    const at = now();
    if (at >= jam.startsAt && at <= jam.endsAt) {
      const grants = grantFromPlan({
        id: createId('grn'),
        source: 'build_jam',
        planKey: 'project_boost',
        subjectType: 'project',
        subjectId: projectId,
        startsAt: jam.startsAt,
        expiresAt: jam.endsAt,
      });
      this.db.grants.push(
        ...grants.filter(
          (grant) =>
            !this.db.grants.some(
              (saved) =>
                saved.source === grant.source &&
                saved.planKey === grant.planKey &&
                saved.key === grant.key &&
                saved.subjectType === grant.subjectType &&
                saved.subjectId === grant.subjectId &&
                saved.startsAt === grant.startsAt &&
                saved.expiresAt === grant.expiresAt,
            ),
        ),
      );
    }
    return team;
  }

  async submitJam(userId: string, teamId: string, title: string, demoUrl: string) {
    const team = this.db.jamTeams.find((item) => item.id === teamId);
    if (!team) throw new DomainError('NOT_FOUND', 'Team not found');
    await this.requireView(userId, this.project(team.projectId));
    const submission = {
      id: createId('sub'),
      jamId: team.jamId,
      teamId: team.id,
      projectId: team.projectId,
      title,
      demoUrl,
      releaseId: null,
    };
    this.db.jamSubmissions.push(submission);
    return submission;
  }

  async scoreSubmission(judgeId: string, submissionId: string, score: number, rubric: string) {
    const submission = this.db.jamSubmissions.find((item) => item.id === submissionId);
    if (!submission) throw new DomainError('NOT_FOUND', 'Submission not found');
    const jam = this.db.jams.find((item) => item.id === submission.jamId);
    if (!jam) throw new DomainError('NOT_FOUND', 'Jam not found');
    await this.requireCap(judgeId, 'jam.host');
    if (jam.sponsorUserId !== judgeId && !this.user(judgeId).isPlatformAdmin) {
      throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'jam.host' });
    }
    this.db.jamScores = this.db.jamScores.filter(
      (item) => !(item.submissionId === submissionId && item.judgeUserId === judgeId),
    );
    const row = { submissionId, judgeUserId: judgeId, score, rubric };
    this.db.jamScores.push(row);
    return row;
  }

  async jamGallery(jamId: string) {
    return this.db.jamSubmissions
      .filter((item) => item.jamId === jamId)
      .map((submission) => ({
        ...submission,
        averageScore:
          average(
            this.db.jamScores.filter((score) => score.submissionId === submission.id).map((score) => score.score),
          ) ?? 0,
      }));
  }

  async inbox(userId: string) {
    return this.db.notifications
      .filter((item) => item.userId === userId && canReadReplyNotification(this.db,item,userId))
      .map(actionableNotification)
      .sort(compareNotificationsNewestFirst);
  }

  async queryInbox(userId: string, query: InboxQuery = {}) {
    return pageNotifications(
      this.db.notifications.filter((item) => item.userId === userId && canReadReplyNotification(this.db,item,userId)),
      query,
    );
  }

  async markNotificationRead(userId: string, notificationId: string, read: boolean) {
    if (typeof read !== 'boolean') throw new DomainError('INVALID_INPUT', 'Invalid notification read state');
    const notification = this.db.notifications.find(
      (item) => item.id === notificationId && item.userId === userId && canReadReplyNotification(this.db,item,userId),
    );
    if (!notification) throw new DomainError('NOT_FOUND', 'Notification not found');
    notification.read = read;
    notification.readAt = read ? (notification.readAt ?? now()) : null;
    return actionableNotification(notification);
  }

  async archiveNotifications(userId: string, notificationIds: readonly string[]) {
    const ids = new Set(normalizeNotificationIds(notificationIds));
    if (ids.size === 0) return [];
    const archivedAt = now();
    const notifications = this.db.notifications.filter(
      (item) => item.userId === userId && ids.has(item.id) && canReadReplyNotification(this.db,item,userId),
    );
    for (const notification of notifications) {
      notification.archivedAt ??= archivedAt;
    }
    return notifications.map(actionableNotification).sort(compareNotificationsNewestFirst);
  }

  private requireRun(runId: string) {
    const run = this.db.runs.find((item) => item.id === runId);
    if (!run) throw new DomainError('NOT_FOUND', 'Run not found');
    return run;
  }

  private notify(userId: string, title: string, body: string) {
    if (!userId) return;
    this.db.notifications.push({
      id: createId('ntf'),
      userId,
      title,
      body,
      read: false,
      createdAt: now(),
    });
  }

  private notifyMaintainers(projectId: string, body: string) {
    for (const member of this.db.projectMembers.filter(
      (item) => item.projectId === projectId && ['OWNER', 'ADMIN', 'MAINTAINER'].includes(item.role),
    )) {
      this.notify(member.userId, 'Project update', body);
    }
  }

  private audit(actorUserId: string | null, action: string, entityType: string, entityId: string) {
    this.db.audit.push({
      id: createId('aud'),
      actorUserId,
      action,
      entityType,
      entityId,
      createdAt: now(),
    });
  }

  createLocalUser(input: CreateLocalUserInput) {
    return queries.createLocalUser(this, input);
  }

  createSeedUser(input: SeedUserInput) {
    return queries.createSeedUser(this, input);
  }
  createRelease(userId: string, projectId: string, input: { title: string; tag: string; body: string }) {
    return queries.createRelease(this, userId, projectId, input);
  }
  listPublicJams() {
    return queries.listPublicJams(this);
  }
  getJamBySlug(jamSlug: string) {
    return queries.getJamBySlug(this, jamSlug);
  }
  listOwnJamTeams(userId: string, jamId: string) {
    return queries.listOwnJamTeams(this, userId, jamId);
  }
  listActorProjects(userId: string) {
    return queries.listActorProjects(this, userId);
  }
  async listActorOrganizations(userId: string) {
    const memberIds = new Set(this.db.organizationMembers.filter((member) => member.userId === userId).map((member) => member.organizationId));
    return this.db.organizations.filter((org) => memberIds.has(org.id))
      .map(({ id, slug, name }) => ({ id, slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  }
  async listFollowedPublicProjects(userId: string): Promise<Project[]> {
    const followedIds = new Set(this.db.projectFollows.filter((follow) => follow.userId === userId).map((follow) => follow.projectId));
    return (await this.searchProjects(userId)).filter((project) => project.visibility === 'PUBLIC' && followedIds.has(project.id));
  }
  listPersonalRunners(userId: string) {
    return queries.listPersonalRunners(this, userId);
  }
  updateProfile(actorId: string, input: ProfileDetailsPatch, expected?: ProfileDetailsPatch) {
    return updateProfile(this, actorId, input, expected);
  }

  getPublicProfile(username: string, expectedUserId?: string) {
    return queries.getPublicProfile(this, username, expectedUserId);
  }
  loadProjectWorkspace(projectSlug: string, viewerId: string | null) {
    return queries.loadProjectWorkspace(this, projectSlug, viewerId);
  }
  listProjectHome(projectSlug: string, viewerId: string | null) {
    return queries.listProjectHome(this, projectSlug, viewerId);
  }
  confirmProjectProgressBaseline(actorId: string, projectSlug: string) { return confirmProjectProgressBaseline(this, actorId, projectSlug); }
  getProjectProgress(projectSlug: string, viewerId: string | null) { return getProjectProgress(this, projectSlug, viewerId); }
  listPublicProjectCards(projectIds: string[]) { return listPublicProjectCards(this, projectIds); }
  getProjectRoadmap(projectSlug: string, viewerId: string | null) { return projectRoadmap.getProjectRoadmap(this, projectSlug, viewerId); }
  updateProjectRoadmap(actorId: string, projectSlug: string, input: UpdateProjectRoadmapInput) { return projectRoadmap.updateProjectRoadmap(this, actorId, projectSlug, input); }
  listProjectTaskPage(projectSlug: string, viewerId: string | null, input?: taskListPage.TaskPageRequest) {
    return taskListPage.listProjectTaskPage(this, projectSlug, viewerId, input);
  }
  /** File fixture: the same anonymous scoped reads the Postgres query replaces, page by page. */
  async listPublicQuests(): Promise<PublicQuest[]> {
    const projects = (await this.searchProjects(null, '')).filter((project) => project.visibility === 'PUBLIC');
    const quests: PublicQuest[] = [];
    // Byte order of name, then id: the same order as Postgres `COLLATE "C"`.
    const bytes = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));
    for (const project of [...projects].sort((a, b) => bytes(a.name, b.name) || bytes(a.id, b.id))) {
      let cursor: string | undefined;
      do {
        const page = await this.listProjectTaskPage(project.slug, null, { view: 'open', pageSize: 100, cursor });
        for (const task of page.tasks) {
          if (CLOSED_TASK_STATUSES.has(task.status)) continue;
          const sizeClass = this.db.questGauntletSettings.find((item) => item.taskId === task.id)?.settings.sizeClass ?? null;
          quests.push({ project: { slug: project.slug, name: project.name, category: project.category }, task, sizeClass });
          if (quests.length >= PUBLIC_QUEST_LIMIT) return quests;
        }
        cursor = page.page.nextCursor ?? undefined;
      } while (cursor);
    }
    return quests;
  }
  listProjectTasks(projectSlug: string, viewerId: string | null) {
    return queries.listProjectTasks(this, projectSlug, viewerId);
  }
  getScopedChannelMetadata(slug: string, channelId: string, viewerId: string | null) { return channelHistory.getScopedChannelMetadata(this, slug, channelId, viewerId); }
  readMessageThread(slug:string,threadId:string,viewerId:string|null,query?:MessageThreadQuery) { return messageThreads.readMessageThread(this,slug,threadId,viewerId,query); }
  postThreadReply(actorId:string,slug:string,threadId:string,body:string,nonce:string) { return messageThreads.postThreadReply(this,actorId,slug,threadId,body,nonce); }
  setThreadSubscription(actorId:string,slug:string,threadId:string,active:boolean) { return messageThreads.setThreadSubscription(this,actorId,slug,threadId,active); }
  setMessageReaction(actorId: string, slug: string, channelId: string, messageId: string, key: MessageReactionKey, active: boolean) { return messageReactions.setMessageReaction(this, actorId, slug, channelId, messageId, key, active); }
  readChannelHistory(slug: string, channelId: string, viewerId: string | null, query?: ChannelHistoryQuery) { return channelHistory.readChannelHistory(this, slug, channelId, viewerId, query); }
  advanceChannelRead(actorId: string, slug: string, channelId: string, throughMessageId: string) { return channelHistory.advanceChannelRead(this, actorId, slug, channelId, throughMessageId); }
  listChannelUnread(slug: string, viewerId: string | null) { return channelHistory.listChannelUnread(this, slug, viewerId); }

  readChannelConversation(projectSlug: string, channelId: string, viewerId: string | null, query?: ChannelConversationQuery) {
    return channelConversation.readChannelConversation(this, projectSlug, channelId, viewerId, query);
  }

  getScopedChannel(projectSlug: string, channelId: string, viewerId: string | null) {
    return queries.getScopedChannel(this, projectSlug, channelId, viewerId);
  }
  getScopedTaskView(projectSlug: string, taskId: string, viewerId: string | null) {
    return queries.getScopedTaskView(this, projectSlug, taskId, viewerId);
  }
  getTaskWorkBrief(projectSlug: string, taskId: string, viewerId: string | null) {
    return queries.getTaskWorkBrief(this, projectSlug, taskId, viewerId);
  }
  getScopedRunView(projectSlug: string, runId: string, viewerId: string | null) {
    return queries.getScopedRunView(this, projectSlug, runId, viewerId);
  }
  getRunExecution(projectSlug: string, runId: string, viewerId: string | null) {
    return queries.getRunExecution(this, projectSlug, runId, viewerId);
  }
  listProjectProposals(projectSlug: string, viewerId: string | null) {
    return queries.listProjectProposals(this, projectSlug, viewerId);
  }
  getScopedProposalView(projectSlug: string, proposalId: string, viewerId: string | null) {
    return queries.getScopedProposalView(this, projectSlug, proposalId, viewerId);
  }
  listProjectBuildSlots(projectSlug: string, viewerId: string | null) {
    return queries.listProjectBuildSlots(this, projectSlug, viewerId);
  }
  getScopedBuildSlotView(projectSlug: string, slotId: string, viewerId: string | null) {
    return queries.getScopedBuildSlotView(this, projectSlug, slotId, viewerId);
  }
  listProjectPulls(projectSlug: string, viewerId: string | null) {
    return queries.listProjectPulls(this, projectSlug, viewerId);
  }
  getScopedPullView(projectSlug: string, pullNumber: string, viewerId: string | null) {
    return queries.getScopedPullView(this, projectSlug, pullNumber, viewerId);
  }
  listProjectReleases(projectSlug: string, viewerId: string | null) {
    return queries.listProjectReleases(this, projectSlug, viewerId);
  }
  getScopedRelease(projectSlug: string, releaseId: string, viewerId: string | null) {
    return queries.getScopedRelease(this, projectSlug, releaseId, viewerId);
  }
  listProjectMembers(projectSlug: string, viewerId: string | null) {
    return queries.listProjectMembers(this, projectSlug, viewerId);
  }
  getProjectTreasury(projectSlug: string, viewerId: string | null) {
    return queries.getProjectTreasury(this, projectSlug, viewerId);
  }
  listPublicProjectOverview(projectSlug: string, viewerId: string | null) {
    return queries.listPublicProjectOverview(this, projectSlug, viewerId);
  }
  getPublicProjectNeedSummaries(query: import('./project-needs.js').PublicProjectNeedSummariesQuery) { return projectNeeds.getPublicProjectNeedSummaries(this, query); }
  getProjectNeed(slug: string, id: string, viewerId: string | null) { return projectNeeds.getProjectNeed(this, slug, id, viewerId); }
  findCreatedProjectNeed(actorId: string, slug: string, requestKey: string) { return projectNeeds.findCreatedProjectNeed(this, actorId, slug, requestKey); }
  publishProjectNeed(actorId: string, slug: string, input: PublishProjectNeedInput) { return projectNeeds.publishProjectNeed(this, actorId, slug, input); }
  updateProjectNeed(actorId: string, slug: string, id: string, input: UpdateProjectNeedInput) { return projectNeeds.updateProjectNeed(this, actorId, slug, id, input); }
  setProjectNeedStatus(actorId: string, slug: string, id: string, input: SetProjectNeedStatusInput) { return projectNeeds.setProjectNeedStatus(this, actorId, slug, id, input); }
  listProjectNeeds(slug: string, viewerId: string | null, query?: ProjectNeedsQuery) { return projectNeeds.listProjectNeeds(this, slug, viewerId, query); }
  listPublicProjectNeeds(query?: PublicProjectNeedsQuery) { return projectNeeds.listPublicProjectNeeds(this, query); }

  updateProjectCampaignContent(actorId: string, projectSlug: string, input: UpdateProjectCampaignContentInput) {
    return updateProjectCampaignContent(this, actorId, projectSlug, input);
  }
  updateProjectIdentity(actorId: string, projectSlug: string, input: UpdateProjectIdentityInput) {
    return projectIdentity.updateProjectIdentity(this, actorId, projectSlug, input);
  }
  updateProjectCategory(actorId: string, projectSlug: string, input: UpdateProjectCategoryInput) {
    return projectIdentity.updateProjectCategory(this, actorId, projectSlug, input);
  }
  canEditProjectIdentity(actorId: string, projectSlug: string) {
    return projectIdentity.canEditProjectIdentity(this, actorId, projectSlug);
  }
  getProjectCampaignContent(projectSlug: string, viewerId: string | null) {
    return queries.getProjectCampaignContent(this, projectSlug, viewerId);
  }
  listOrganizationMembers(orgSlug: string, viewerId: string | null) {
    return queries.listOrganizationMembers(this, orgSlug, viewerId);
  }
  listTreasuryLedger(projectSlug: string, viewerId: string | null) {
    return queries.listTreasuryLedger(this, projectSlug, viewerId);
  }
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) {
    return false;
  }
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const actual = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function isInFlightRun(status: RunStatus): boolean {
  return (
    status === 'STARTING' ||
    status === 'RUNNING' ||
    status === 'PAUSED' ||
    status === 'BLOCKED_PROVIDER_LIMIT' ||
    status === 'BLOCKED_POLICY' ||
    status === 'BLOCKED_INPUT'
  );
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
