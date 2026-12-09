import * as gauntlet from './gauntlet.js';
import * as projectNeeds from './project-needs.js';
import type { ProjectNeedsQuery, PublicProjectNeedsQuery, PublishProjectNeedInput, UpdateProjectNeedInput, SetProjectNeedStatusInput } from '../project-needs.js';
import * as messageThreads from './message-threads.js';
import type { MessageThreadQuery } from '../message-threads.js';
import * as messageReactions from './message-reactions.js';
import type { MessageReactionKey } from '../message-reactions.js';
import * as channelHistory from './channel-history.js';
import type { ChannelHistoryQuery } from '../channel-history.js';
import { getProjectProgress, confirmProjectProgressBaseline, listPublicProjectCards } from './project-progress.js';
import * as projectRoadmap from './project-roadmap.js';
import type { UpdateProjectRoadmapInput } from '../project-roadmap.js';
import type { CreateTaskQuestionInput, RecordTaskQuestionDecisionInput, QuestionPageQuery } from '../task-questions.js';
import * as taskQuestions from './task-questions.js';
import * as feedback from '../feedback.js';
import { pgFeedbackStore } from './feedback.js';
import type { OrganizationDetailsPatch } from '../organization-details.js';
import type { ProfileDetailsPatch } from '../profile-details.js';
import * as channelConversation from './channel-conversation.js';
import type { ChannelConversationQuery } from '../channel-conversation.js';
import * as taskPlanning from './task-planning-requirements.js';
import type { TaskPlanningRequirements } from '../task-planning-requirements.js';
import * as projectMedia from './project-media.js';
import type { CreateStagedProjectMediaInput, ProjectMedia, ProjectMediaSelection, StagedProjectMedia, UpdateProjectMediaInput } from '../project-media.js';
import type { CreateTaskPublicationCorrectionInput, TaskPublicationCorrectionLookup } from '../task-publication-corrections.js';
import * as publicationCorrections from './task-publication-corrections.js';
import * as taskReviewMessages from './task-review-messages.js';
import type { TaskReviewMessageQuery, TaskReviewMessagePage } from '../task-review-messages.js';
import { updateProjectCampaignContent } from './project-campaign-write.js';
import * as projectIdentity from './project-identity.js';
import type { UpdateProjectIdentityInput } from '../project-identity.js';
import type { UpdateProjectCategoryInput } from '../project-category.js';
import type { UpdateProjectCampaignContentInput } from '../project-campaign-write.js';
import * as taskListPage from './task-list-page.js';
import type { TaskPageRequest } from '../task-list-page.js';
import * as publicationPlans from './task-publication-plans.js';
import { closeQuest, supersedeLegacyTask } from './task-supersession.js';
import type { CloseQuestInput, SupersedeLegacyTaskInput } from '../task-supersession.js';
import type { PublishedTaskPlanRequest, PublishedTaskPlanPage, PublishedTaskPlanHeaderPage, PublishedTaskPlanTaskRequest, PublishedTaskPlanTaskPage } from '../task-publication-plans.js';
import * as publicationDrafts from './task-publication-drafts.js';
import * as sourceControl from './source-control.js';
import * as maintainerReview from './task-publication-maintainer-review.js';
import type { SubmitMaintainerReviewInput } from '../task-publication-maintainer-review.js';
import * as taskPublications from './task-publications.js';
import type { SaveTaskPublicationDraftInput, SubmitTaskPublicationDraftInput, TaskPublicationDraft, SubmitTaskPublicationInput, WithdrawTaskPublicationInput } from '../task-publication-types.js';
import * as publicationWithdrawal from './task-publication-withdrawal.js';
import type {
  Capability,
  ProjectRole,
  ProposalAnalysisUpdateInput,
  ProposalPollInput,
  TaskRevisionFields,
} from '@multiplayer/domain';
import { defaultAdapters, type AppAdapters } from '../app.js';
import type { AppContract, TrustedSeeding } from '../contract.js';
import type { Project, Task, TaskModelRequirement } from '../models.js';
import type { CreateProjectFields } from '../project-create.js';
import type { CreateLocalUserInput, SeedUserInput } from '../query-types.js';
import { createServicePool, serviceDatabaseUrl } from '@multiplayer/db';
import type { PgContext, Pool } from './client.js';
import * as auth from './auth.js';
import * as economy from './economy.js';
import * as execution from './execution.js';
import * as governance from './governance.js';
import * as identity from './identity.js';
import { listFollowedPublicProjects } from './followed-projects.js';
import * as membership from './membership.js';
import * as notificationTriage from './notification-triage.js';
import * as sessions from './sessions.js';
import * as social from './social.js';

export interface PgAppOptions {
  pool: Pool;
  servicePool?: Pool;
  adapters?: AppAdapters;
}

export class PgApp implements AppContract, TrustedSeeding {
  createTaskQuestion(actor: string, slug: string, input: CreateTaskQuestionInput) {
    return taskQuestions.createTaskQuestion(this.ctx(), actor, slug, input);
  }
  getTaskQuestion(slug: string, id: string, actor: string | null) {
    return taskQuestions.getTaskQuestion(this.ctx(), slug, id, actor);
  }
  listTaskQuestions(slug: string, taskId: string, actor: string | null, query?: QuestionPageQuery) {
    return taskQuestions.listTaskQuestions(this.ctx(), slug, taskId, actor, query);
  }
  recordTaskQuestionDecision(
    actor: string,
    slug: string,
    id: string,
    input: RecordTaskQuestionDecisionInput,
  ) {
    return taskQuestions.recordTaskQuestionDecision(this.ctx(), actor, slug, id, input);
  }
  listTaskQuestionDecisions(
    slug: string,
    id: string,
    actor: string | null,
    query?: QuestionPageQuery,
  ) {
    return taskQuestions.listTaskQuestionDecisions(this.ctx(), slug, id, actor, query);
  }

  contactEmail?: import('../contact-email.js').ContactEmailService | undefined;
  feedbackAvailable(): boolean { return this.adapters.feedback !== undefined; }
  submitFeedback(input: feedback.FeedbackInput, context: feedback.FeedbackContext) { return feedback.submitFeedback(pgFeedbackStore(this.servicePool), this.adapters.feedback, input, context); }
  getFeedbackStatus(nonce: string) { return feedback.getFeedbackStatus(pgFeedbackStore(this.servicePool), this.adapters.feedback, nonce); }
  async createStagedProjectMedia(actorId: string, input: CreateStagedProjectMediaInput): Promise<StagedProjectMedia> { return projectMedia.createStagedProjectMedia(this.ctx(), actorId, input); }
  async listStagedProjectMedia(actorId: string): Promise<StagedProjectMedia[]> { return projectMedia.listStagedProjectMedia(this.ctx(), actorId); }
  async listProjectMedia(slug: string, viewerId: string | null): Promise<ProjectMedia[]> { return projectMedia.listProjectMedia(this.ctx(), slug, viewerId); }
  async readProjectMedia(id: string, viewerId: string | null): Promise<{ media: ProjectMedia; bytes: Uint8Array } | null> { return projectMedia.readProjectMedia(this.ctx(), id, viewerId); }
  async deleteStagedProjectMedia(actorId: string, id: string): Promise<void> { return projectMedia.deleteStagedProjectMedia(this.ctx(), actorId, id); }
  async updateStagedProjectMediaDetails(actorId: string, selections: ProjectMediaSelection[]): Promise<StagedProjectMedia[]> { return projectMedia.updateStagedProjectMediaDetails(this.ctx(), actorId, selections); }
  async updateProjectMedia(actorId: string, slug: string, input: UpdateProjectMediaInput): Promise<ProjectMedia[]> { return projectMedia.updateProjectMedia(this.ctx(), actorId, slug, input); }

  readonly adapters: AppAdapters;
  readonly pool: Pool;
  readonly servicePool: Pool;

  constructor(options: PgAppOptions) {
    this.pool = options.pool;
    this.servicePool =
      options.servicePool ??
      createServicePool(
        process.env.DATABASE_URL ?? process.env.TEST_PG_URL ?? serviceDatabaseUrl('postgres://localhost/multiplayer'),
      );
    this.adapters = options.adapters ?? defaultAdapters();
  }

  beginGitHubRepositoryConnection(actorId: string, projectSlug?: string | null, purpose?: import('../source-control.js').GitHubConnectionPurpose) {
    return sourceControl.beginGitHubRepositoryConnection(this.ctx(), actorId, projectSlug, purpose);
  }

  completeGitHubRepositoryConnection(actorId: string, input: { state: string; code: string; signal?: AbortSignal }) {
    return sourceControl.completeGitHubRepositoryConnection(this.ctx(), actorId, input);
  }

  cancelGitHubRepositoryConnection(actorId: string, state: string) {
    return sourceControl.cancelGitHubRepositoryConnection(this.ctx(), actorId, state);
  }

  getSourceControlIdentity(actorId: string) {
    return sourceControl.getSourceControlIdentity(this.ctx(), actorId);
  }

  listGitHubRepositoryCandidates(actorId: string, projectSlug?: string | null) {
    return sourceControl.listGitHubRepositoryCandidates(this.ctx(), actorId, projectSlug);
  }

  verifyGitHubRepositoryCandidate(actorId: string, candidateId: string) {
    return sourceControl.verifyGitHubRepositoryCandidate(this.ctx(), actorId, candidateId);
  }

  connectGitHubRepository(actorId: string, input: { projectSlug: string; candidateId: string }) {
    return sourceControl.connectGitHubRepository(this.ctx(), actorId, input);
  }

  getProjectRepositoryConnection(projectSlug: string, viewerId: string | null) {
    return sourceControl.getProjectRepositoryConnection(this.ctx(), projectSlug, viewerId);
  }

  createProjectWithRepository(
    actorId: string,
    input: {
      project: CreateProjectFields;
      repositoryCandidateId: string;
      orderedMediaIds?: string[];
    },
  ) {
    return sourceControl.createProjectWithRepository(this.ctx(), actorId, input);
  }

  private ctx(): PgContext {
    return { pool: this.pool, servicePool: this.servicePool, adapters: this.adapters };
  }

  viewer(userId: string | null) {
    return identity.viewer(this.ctx(), userId);
  }
  capabilitiesFor(userId: string, project: Project) {
    return identity.capabilitiesFor(this.ctx(), userId, project);
  }
  requireView(userId: string | null, project: Project) {
    return identity.requireView(this.ctx(), userId, project);
  }
  requireCap(userId: string, cap: Capability): Promise<void>;
  requireCap(userId: string, project: Project, cap: Capability): Promise<void>;
  requireCap(userId: string, projectOrCap: Project | Capability, cap?: Capability) {
    return identity.requireCap(this.ctx(), userId, projectOrCap, cap);
  }
  userEntitlements(userId: string, at?: number) {
    return identity.userEntitlements(this.ctx(), userId, at);
  }
  projectEntitlements(projectId: string, at?: number) {
    return identity.projectEntitlements(this.ctx(), projectId, at);
  }
  canViewOrganization(orgId: string, userId: string | null) {
    return identity.canViewOrganization(this.ctx(), orgId, userId);
  }
  updateOrganizationDetails(actorId: string, slug: string, input: OrganizationDetailsPatch, expected?: OrganizationDetailsPatch) {
    return identity.updateOrganizationDetails(this.ctx(), actorId, slug, input, expected);
  }

  getOrganization(slug: string, userId: string | null) {
    return identity.getOrganization(this.ctx(), slug, userId);
  }
  listOrganizationProjects(orgId: string, userId: string | null) {
    return identity.listOrganizationProjects(this.ctx(), orgId, userId);
  }
  createOrganization(userId: string, input: { name: string; slug: string }) {
    return identity.createOrganization(this.ctx(), userId, input);
  }
  createSeedProject(userId: string, input: CreateProjectFields) {
    return identity.createSeedProject(this.ctx(), userId, input);
  }
  getProjectBySlug(slug: string, userId: string | null) {
    return identity.getProjectBySlug(this.ctx(), slug, userId);
  }
  getPublicProject(slug: string, userId: string | null) {
    return identity.getPublicProject(this.ctx(), slug, userId);
  }
  searchProjects(userId: string | null, query?: string) {
    return identity.searchProjects(this.ctx(), userId, query);
  }
  signIn(email: string, password: string) {
    return sessions.signIn(this.ctx(), email, password);
  }
  sessionUser(token: string | null) {
    return sessions.sessionUser(this.ctx(), token);
  }
  resolveSupabaseActor(identity: import('../auth/supabase-provider.js').SupabaseVerifiedIdentity) {
    return auth.resolveSupabaseActor(this.ctx(), identity);
  }
  completeSupabaseSignIn(input: {
    identity: import('../auth/supabase-provider.js').SupabaseVerifiedIdentity;
    ip?: string | null;
    userAgent?: string | null;
    passwordRecovery?: true;
  }) {
    return auth.completeSupabaseSignIn(this.ctx(), input);
  }
  beginGitHubOAuth(input: { redirectTo?: string | null; reauthSessionToken?: string | null }) {
    return auth.beginGitHubOAuth(this.ctx(), input);
  }
  completeGitHubOAuth(input: {
    state: string;
    code: string;
    ip?: string | null;
    userAgent?: string | null;
  }) {
    return auth.completeGitHubOAuth(this.ctx(), input);
  }
  beginMagicLink(input: {
    email: string;
    redirectTo?: string | null;
    reauthSessionToken?: string | null;
  }) {
    return auth.beginMagicLink(this.ctx(), input);
  }
  requestEmailVerification(sessionToken: string) {
    return auth.requestEmailVerification(this.ctx(), sessionToken);
  }

  completeEmailVerification(input: { token: string; sessionToken: string }) {
    return auth.completeEmailVerification(this.ctx(), input);
  }

  completeMagicLink(input: { token: string; ip?: string | null; userAgent?: string | null }) {
    return auth.completeMagicLink(this.ctx(), input);
  }
  claimUsername(sessionToken: string, username: string) {
    return auth.claimUsername(this.ctx(), sessionToken, username);
  }
  listSessions(sessionToken: string) {
    return sessions.listSessions(this.ctx(), sessionToken);
  }
  revokeSession(sessionToken: string, sessionId: string) {
    return sessions.revokeSession(this.ctx(), sessionToken, sessionId);
  }
  revokeOtherSessions(sessionToken: string) {
    return sessions.revokeOtherSessions(this.ctx(), sessionToken);
  }

  revokeExternalSessions(input: { provider: 'clerk'; externalSessionId?: string; userSubject?: string }) {
    return sessions.revokeExternalSessions(this.ctx(), input);
  }
  signOut(sessionToken: string) {
    return sessions.signOut(this.ctx(), sessionToken);
  }
  refreshSession(refreshToken: string) {
    return sessions.refreshSession(this.ctx(), refreshToken);
  }
  reauthenticate(sessionToken: string, password: string) {
    return sessions.reauthenticate(this.ctx(), sessionToken, password);
  }
  requireRecentReauth(sessionToken: string) {
    return sessions.requireRecentReauth(this.ctx(), sessionToken);
  }
  revokeInvite(actorId: string, inviteId: string) {
    return membership.revokeInvite(this.ctx(), actorId, inviteId);
  }
  createProjectJoinLink(actorId: string, projectId: string, input?: { expiresInMs?: number }) {
    return membership.createProjectJoinLink(this.ctx(), actorId, projectId, input);
  }
  revokeProjectJoinLink(actorId: string, projectId: string, linkId: string) {
    return membership.revokeProjectJoinLink(this.ctx(), actorId, projectId, linkId);
  }
  listProjectJoinLinks(actorId: string, projectId: string) {
    return membership.listProjectJoinLinks(this.ctx(), actorId, projectId);
  }
  joinProjectByLink(userId: string, token: string) {
    return membership.joinProjectByLink(this.ctx(), userId, token);
  }
  requestToJoin(userId: string, projectId: string, input?: { message?: string; linkToken?: string }) {
    return membership.requestToJoin(this.ctx(), userId, projectId, input);
  }
  listJoinRequests(actorId: string, projectId: string) {
    return membership.listJoinRequests(this.ctx(), actorId, projectId);
  }
  approveJoinRequest(sessionToken: string, requestId: string) {
    return membership.approveJoinRequest(this.ctx(), sessionToken, requestId);
  }
  denyJoinRequest(sessionToken: string, requestId: string) {
    return membership.denyJoinRequest(this.ctx(), sessionToken, requestId);
  }
  setMemberRole(sessionToken: string, projectId: string, userId: string, role: ProjectRole) {
    return membership.setMemberRole(this.ctx(), sessionToken, projectId, userId, role);
  }
  removeMember(sessionToken: string, projectId: string, userId: string) {
    return membership.removeMember(this.ctx(), sessionToken, projectId, userId);
  }

  followProject(userId: string, projectId: string) {
    return social.followProject(this.ctx(), userId, projectId);
  }
  unfollowProject(userId: string, projectId: string) {
    return social.unfollowProject(this.ctx(), userId, projectId);
  }
  isFollowingProject(userId: string, projectId: string) {
    return social.isFollowingProject(this.ctx(), userId, projectId);
  }
  joinCommunity(userId: string, projectId: string) {
    return social.joinCommunity(this.ctx(), userId, projectId);
  }
  inviteToProject(actorId: string, projectId: string, email: string, role?: ProjectRole) {
    return social.inviteToProject(this.ctx(), actorId, projectId, email, role);
  }
  acceptInvite(userId: string, token: string) {
    return social.acceptInvite(this.ctx(), userId, token);
  }
  requestBuilder(userId: string, projectId: string) {
    return social.requestBuilder(this.ctx(), userId, projectId);
  }
  grantBuilder(actorId: string, projectId: string, userId: string) {
    return social.grantBuilder(this.ctx(), actorId, projectId, userId);
  }
  sponsorBuilder(actorId: string, projectId: string, userId: string) {
    return social.sponsorBuilder(this.ctx(), actorId, projectId, userId);
  }
  externalUnsponsoredBuilderCount(userId: string) {
    return social.externalUnsponsoredBuilderCount(this.ctx(), userId);
  }

  postMessage(userId: string, channelId: string, body: string, nonce?: string) {
    return governance.postMessage(this.ctx(), userId, channelId, body, nonce);
  }
  createProposal(userId: string, projectId: string, title: string, body: string, poll?: ProposalPollInput) {
    return governance.createProposal(this.ctx(), userId, projectId, title, body, poll);
  }
  updateProposalAnalysis(userId: string, proposalId: string, input: ProposalAnalysisUpdateInput) {
    return governance.updateProposalAnalysis(this.ctx(), userId, proposalId, input);
  }
  openVote(userId: string, proposalId: string) {
    return governance.openVote(this.ctx(), userId, proposalId);
  }
  vote(userId: string, proposalId: string, option: string) {
    return governance.vote(this.ctx(), userId, proposalId, option);
  }
  decideProposal(userId: string, proposalId: string, approved: boolean, approvedOptionKey?: string) {
    return governance.decideProposal(this.ctx(), userId, proposalId, approved, approvedOptionKey);
  }
  listTaskReviewMessages(userId: string, query: TaskReviewMessageQuery = {}): Promise<TaskReviewMessagePage> {
    return taskReviewMessages.listTaskReviewMessages(this.ctx(), userId, query);
  }
  listPublishedTaskPlanHeaders(projectSlug: string, viewerId: string | null, input: PublishedTaskPlanRequest = {}): Promise<PublishedTaskPlanHeaderPage> {
    return publicationPlans.listPublishedTaskPlanHeaders(this.ctx(), projectSlug, viewerId, input);
  }
  getPublishedTaskPlanTaskPage(projectSlug: string, publicationId: string, viewerId: string | null, input: PublishedTaskPlanTaskRequest = {}): Promise<PublishedTaskPlanTaskPage> {
    return publicationPlans.getPublishedTaskPlanTaskPage(this.ctx(), projectSlug, publicationId, viewerId, input);
  }
  listPublishedTaskPlans(projectSlug: string, viewerId: string | null, input: PublishedTaskPlanRequest = {}): Promise<PublishedTaskPlanPage> {
    return publicationPlans.listPublishedTaskPlans(this.ctx(), projectSlug, viewerId, input);
  }
  getTaskPublicationCorrectionDraft(actorId: string, slug: string, input: TaskPublicationCorrectionLookup) {
    return publicationCorrections.getTaskPublicationCorrectionDraft(this.ctx(), actorId, slug, input);
  }
  createTaskPublicationCorrectionDraft(actorId: string, slug: string, input: CreateTaskPublicationCorrectionInput) {
    return publicationCorrections.createTaskPublicationCorrectionDraft(this.ctx(), actorId, slug, input);
  }
  getTaskPublicationDraft(projectSlug: string, proposalId: string, viewerId: string | null): Promise<TaskPublicationDraft | null> {
    return publicationDrafts.getTaskPublicationDraft(this.ctx(), projectSlug, proposalId, viewerId);
  }
  saveTaskPublicationDraft(userId: string, projectId: string, input: SaveTaskPublicationDraftInput) {
    return publicationDrafts.saveTaskPublicationDraft(this.ctx(), userId, projectId, input);
  }
  submitTaskPublicationDraft(userId: string, projectId: string, input: SubmitTaskPublicationDraftInput) {
    return publicationDrafts.submitTaskPublicationDraft(this.ctx(), userId, projectId, input);
  }

  submitTaskPublication(userId: string, projectId: string, input: SubmitTaskPublicationInput) {
    return taskPublications.submitTaskPublication(this.ctx(), userId, projectId, input);
  }
  reviewTaskPublication(userId: string, publicationId: string, expectedReviewStatus?: 'FAILED') {
    return taskPublications.reviewTaskPublication(this.ctx(), userId, publicationId, expectedReviewStatus);
  }
  getMaintainerReviewBrief(actorId: string, projectSlug: string, publicationId: string) {
    return maintainerReview.getMaintainerReviewBrief(this.ctx(), actorId, projectSlug, publicationId);
  }
  submitMaintainerReview(actorId: string, projectSlug: string, publicationId: string, input: SubmitMaintainerReviewInput) {
    return maintainerReview.submitMaintainerReview(this.ctx(), actorId, projectSlug, publicationId, input);
  }
  withdrawTaskPublication(actorId: string, projectSlug: string, input: WithdrawTaskPublicationInput) {
    return publicationWithdrawal.withdrawTaskPublication(this.ctx(), actorId, projectSlug, input);
  }
  getTaskPublication(projectSlug: string, publicationId: string, viewerId: string | null) {
    return taskPublications.getTaskPublication(this.ctx(), projectSlug, publicationId, viewerId);
  }
  createTask(userId: string, projectId: string, fields: TaskRevisionFields) {
    return governance.createTask(this.ctx(), userId, projectId, fields);
  }
  setTaskPlanningRequirements(actorId: string, taskId: string, requirements: TaskPlanningRequirements | null, expectedRevision: number, expectedModelRequirement?: TaskModelRequirement | null) {
    return taskPlanning.setTaskPlanningRequirements(this.ctx(), actorId, taskId, requirements, expectedRevision, expectedModelRequirement);
  }
  getTaskPlanningRequirements(actorId: string, taskId: string) {
    return taskPlanning.getTaskPlanningRequirements(this.ctx(), actorId, taskId);
  }

  updateTask(userId: string, taskId: string, fields: TaskRevisionFields, expectedRevision?: number) {
    return governance.updateTask(this.ctx(), userId, taskId, fields, expectedRevision);
  }
  supersedeLegacyTask(actorId: string, projectSlug: string, input: SupersedeLegacyTaskInput): Promise<Task> {
    return supersedeLegacyTask(this.ctx(), actorId, projectSlug, input);
  }

  closeQuest(actorId: string, projectSlug: string, input: CloseQuestInput): Promise<Task> {
    return closeQuest(this.ctx(), actorId, projectSlug, input);
  }

  claimTask(userId: string, taskId: string, note?: string | null) {
    return governance.claimTask(this.ctx(), userId, taskId, note);
  }
  releaseTaskClaim(userId: string, taskId: string) {
    return governance.releaseTaskClaim(this.ctx(), userId, taskId);
  }
  releaseOwnTaskClaim(userId: string, taskId: string) {
    return governance.releaseOwnTaskClaim(this.ctx(), userId, taskId);
  }
  setTaskModelRequirement(userId: string, taskId: string, requirement: TaskModelRequirement | null, expectedRequirement?: TaskModelRequirement | null) {
    return governance.setTaskModelRequirement(this.ctx(), userId, taskId, requirement, expectedRequirement);
  }
  activateBuildSlot(userId: string, projectId: string, title: string, taskId?: string | null) {
    return governance.activateBuildSlot(this.ctx(), userId, projectId, title, taskId);
  }
  applyCapacityPass(actorId: string, projectId: string) {
    return governance.applyCapacityPass(this.ctx(), actorId, projectId);
  }
  getScopedTask(projectSlug: string, taskId: string, userId: string | null) {
    return governance.getScopedTask(this.ctx(), projectSlug, taskId, userId);
  }
  getTaskWorkBrief(projectSlug: string, taskId: string, viewerId: string | null) {
    return governance.getTaskWorkBrief(this.ctx(), projectSlug, taskId, viewerId);
  }
  getScopedProposal(projectSlug: string, proposalId: string, userId: string | null) {
    return governance.getScopedProposal(this.ctx(), projectSlug, proposalId, userId);
  }
  getScopedBuildSlot(projectSlug: string, slotId: string, userId: string | null) {
    return governance.getScopedBuildSlot(this.ctx(), projectSlug, slotId, userId);
  }

  pairRunner(
    userId: string,
    input: { name: string; ownership: 'PERSONAL' | 'PROJECT'; projectId?: string; publicKey: string },
  ) {
    return execution.pairRunner(this.ctx(), userId, input);
  }
  revokeRunner(actorId: string, runnerId: string) {
    return execution.revokeRunner(this.ctx(), actorId, runnerId);
  }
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
  ) {
    return execution.offerPledge(this.ctx(), userId, input);
  }
  acceptPledge(actorId: string, pledgeId: string) {
    return execution.acceptPledge(this.ctx(), actorId, pledgeId);
  }
  async claimLease(runnerId: string, token: string, presentedDigest: string) {
    const result = await execution.claimLease(this.ctx(), runnerId, token, presentedDigest);
    return result;
  }
  appendRunEvent(runId: string, type: string, body: string, leaseToken?: string) {
    return execution.appendRunEvent(this.ctx(), runId, type, body, leaseToken);
  }
  markRunRunning(runId: string, leaseToken?: string) {
    return execution.markRunRunning(this.ctx(), runId, leaseToken);
  }
  checkpointRun(runId: string, checkpoint: string, leaseToken?: string) {
    return execution.checkpointRun(this.ctx(), runId, checkpoint, leaseToken);
  }
  blockProviderLimit(runId: string, summary: string, leaseToken?: string) {
    return execution.blockProviderLimit(this.ctx(), runId, summary, leaseToken);
  }
  completeSimulatedRun(runId: string, leaseToken?: string) {
    return execution.completeSimulatedRun(this.ctx(), runId, leaseToken);
  }
  cancelRun(userId: string, runId: string) {
    return execution.cancelRun(this.ctx(), userId, runId);
  }
  getScopedRun(projectSlug: string, runId: string, userId: string | null) {
    return execution.getScopedRun(this.ctx(), projectSlug, runId, userId);
  }
  getScopedPull(projectSlug: string, pullNumber: string, userId: string | null) {
    return execution.getScopedPull(this.ctx(), projectSlug, pullNumber, userId);
  }
  reviewPullRequest(userId: string, projectId: string, pullRequestId: string, approved: boolean) {
    return execution.reviewPullRequest(this.ctx(), userId, projectId, pullRequestId, approved);
  }

  applyBillingWebhook(signature: string, rawBody: string) {
    return economy.applyBillingWebhook(this.ctx(), signature, rawBody);
  }
  applyGitHubWebhook(signature: string, eventName: string, rawBody: string, deliveryId: string) {
    return economy.applyGitHubWebhook(this.ctx(), signature, eventName, rawBody, deliveryId);
  }

  reconcileGauntlet(limit?: number) {
    return gauntlet.reconcileGauntlet(this.ctx(), limit);
  }

  getPublicQuestRecords(username: string) {
    return gauntlet.publicQuestRecords(this.ctx(), username);
  }

  listClaimedQuests(userId: string) {
    return gauntlet.claimedQuests(this.ctx(), userId);
  }

  listReviewQueue(actorId: string, projectSlug: string) {
    return gauntlet.reviewQueue(this.ctx(), actorId, projectSlug);
  }

  rerunQuestGauntlet(actorId: string, projectSlug: string, taskId: string, pullNumber: number) {
    return gauntlet.rerunQuestGauntlet(this.ctx(), actorId, projectSlug, taskId, pullNumber);
  }
  getQuestGauntlet(projectSlug: string, taskId: string, viewerId: string | null) {
    return gauntlet.getQuestGauntlet(this.ctx(), projectSlug, taskId, viewerId);
  }

  setQuestGauntletSettings(actorId: string, projectSlug: string, taskId: string, settings: import('@multiplayer/domain').GauntletSettings | null) {
    return gauntlet.setQuestGauntletSettings(this.ctx(), actorId, projectSlug, taskId, settings);
  }
  applyPlan(
    actorUserId: string,
    subjectType: 'user' | 'project' | 'organization',
    subjectId: string,
    planKey: 'builder_plus' | 'project_boost' | 'project_scale',
  ) {
    return economy.applyPlan(this.ctx(), actorUserId, subjectType, subjectId, planKey);
  }
  creditTreasury(actorId: string, projectId: string, amountMicro: number, reason: string) {
    return economy.creditTreasury(this.ctx(), actorId, projectId, amountMicro, reason);
  }
  createJam(
    actorId: string,
    input: { slug: string; name: string; description: string; startsAt: number; endsAt: number },
  ) {
    return economy.createJam(this.ctx(), actorId, input);
  }
  addJamTrack(actorId: string, jamId: string, name: string) {
    return economy.addJamTrack(this.ctx(), actorId, jamId, name);
  }
  registerJamTeam(userId: string, jamId: string, name: string, projectId: string) {
    return economy.registerJamTeam(this.ctx(), userId, jamId, name, projectId);
  }
  listOwnJamTeams(userId: string, jamId: string) {
    return economy.listOwnJamTeams(this.ctx(), userId, jamId);
  }
  submitJam(userId: string, teamId: string, title: string, demoUrl: string) {
    return economy.submitJam(this.ctx(), userId, teamId, title, demoUrl);
  }
  scoreSubmission(judgeId: string, submissionId: string, score: number, rubric: string) {
    return economy.scoreSubmission(this.ctx(), judgeId, submissionId, score, rubric);
  }
  jamGallery(jamId: string) {
    return economy.jamGallery(this.ctx(), jamId);
  }
  inbox(userId: string) {
    return notificationTriage.inbox(this.ctx(), userId);
  }
  queryInbox(userId: string, query?: import('../query-types.js').InboxQuery) {
    return notificationTriage.queryInbox(this.ctx(), userId, query);
  }
  markNotificationRead(userId: string, notificationId: string, read: boolean) {
    return notificationTriage.markNotificationRead(this.ctx(), userId, notificationId, read);
  }
  archiveNotifications(userId: string, notificationIds: readonly string[]) {
    return notificationTriage.archiveNotifications(this.ctx(), userId, notificationIds);
  }

  createLocalUser(input: CreateLocalUserInput) {
    return identity.createLocalUser(this.ctx(), input);
  }

  createSeedUser(input: SeedUserInput) {
    return identity.createSeedUser(this.ctx(), input);
  }
  createRelease(userId: string, projectId: string, input: { title: string; tag: string; body: string }) {
    return economy.createRelease(this.ctx(), userId, projectId, input);
  }
  listPublicJams() {
    return economy.listPublicJams(this.ctx());
  }
  getJamBySlug(jamSlug: string) {
    return economy.getJamBySlug(this.ctx(), jamSlug);
  }
  listActorProjects(userId: string) {
    return identity.listActorProjects(this.ctx(), userId);
  }
  listActorOrganizations(userId: string) {
    return identity.listActorOrganizations(this.ctx(), userId);
  }
  listFollowedPublicProjects(userId: string) {
    return listFollowedPublicProjects(this.ctx(), userId);
  }
  listPersonalRunners(userId: string) {
    return execution.listPersonalRunners(this.ctx(), userId);
  }
  updateProfile(actorId: string, input: ProfileDetailsPatch, expected?: ProfileDetailsPatch) {
    return identity.updateProfile(this.ctx(), actorId, input, expected);
  }

  getPublicProfile(username: string, expectedUserId?: string) {
    return identity.getPublicProfile(this.ctx(), username, expectedUserId);
  }
  loadProjectWorkspace(projectSlug: string, viewerId: string | null) {
    return identity.loadProjectWorkspace(this.ctx(), projectSlug, viewerId);
  }
  listProjectHome(projectSlug: string, viewerId: string | null) {
    return governance.listProjectHome(this.ctx(), projectSlug, viewerId);
  }
  confirmProjectProgressBaseline(actorId: string, projectSlug: string) { return confirmProjectProgressBaseline(this.ctx(), actorId, projectSlug); }
  getProjectProgress(projectSlug: string, viewerId: string | null) { return getProjectProgress(this.ctx(), projectSlug, viewerId); }
  listPublicProjectCards(projectIds: string[]) { return listPublicProjectCards(this.ctx(), projectIds); }
  getProjectRoadmap(projectSlug: string, viewerId: string | null) { return projectRoadmap.getProjectRoadmap(this.ctx(), projectSlug, viewerId); }
  updateProjectRoadmap(actorId: string, projectSlug: string, input: UpdateProjectRoadmapInput) { return projectRoadmap.updateProjectRoadmap(this.ctx(), actorId, projectSlug, input); }
  listProjectTaskPage(projectSlug: string, viewerId: string | null, input?: TaskPageRequest) {
    return taskListPage.listProjectTaskPage(this.ctx(), projectSlug, viewerId, input);
  }
  listPublicQuests() {
    return taskListPage.listPublicQuests(this.ctx());
  }
  listProjectTasks(projectSlug: string, viewerId: string | null) {
    return governance.listProjectTasks(this.ctx(), projectSlug, viewerId);
  }
  getScopedChannelMetadata(slug: string, channelId: string, viewerId: string | null) { return channelHistory.getScopedChannelMetadata(this.ctx(), slug, channelId, viewerId); }
  readMessageThread(slug:string,threadId:string,viewerId:string|null,query?:MessageThreadQuery) { return messageThreads.readMessageThread(this.ctx(),slug,threadId,viewerId,query); }
  postThreadReply(actorId:string,slug:string,threadId:string,body:string,nonce:string) { return messageThreads.postThreadReply(this.ctx(),actorId,slug,threadId,body,nonce); }
  setThreadSubscription(actorId:string,slug:string,threadId:string,active:boolean) { return messageThreads.setThreadSubscription(this.ctx(),actorId,slug,threadId,active); }
  setMessageReaction(actorId: string, slug: string, channelId: string, messageId: string, key: MessageReactionKey, active: boolean) { return messageReactions.setMessageReaction(this.ctx(), actorId, slug, channelId, messageId, key, active); }
  readChannelHistory(slug: string, channelId: string, viewerId: string | null, query?: ChannelHistoryQuery) { return channelHistory.readChannelHistory(this.ctx(), slug, channelId, viewerId, query); }
  advanceChannelRead(actorId: string, slug: string, channelId: string, throughMessageId: string) { return channelHistory.advanceChannelRead(this.ctx(), actorId, slug, channelId, throughMessageId); }
  listChannelUnread(slug: string, viewerId: string | null) { return channelHistory.listChannelUnread(this.ctx(), slug, viewerId); }

  readChannelConversation(projectSlug: string, channelId: string, viewerId: string | null, query?: ChannelConversationQuery) {
    return channelConversation.readChannelConversation(this.ctx(), projectSlug, channelId, viewerId, query);
  }

  getScopedChannel(projectSlug: string, channelId: string, viewerId: string | null) {
    return governance.getScopedChannel(this.ctx(), projectSlug, channelId, viewerId);
  }
  getScopedTaskView(projectSlug: string, taskId: string, viewerId: string | null) {
    return governance.getScopedTaskView(this.ctx(), projectSlug, taskId, viewerId);
  }
  getScopedRunView(projectSlug: string, runId: string, viewerId: string | null) {
    return execution.getScopedRunView(this.ctx(), projectSlug, runId, viewerId);
  }
  getRunExecution(projectSlug: string, runId: string, viewerId: string | null) {
    return execution.getRunExecution(this.ctx(), projectSlug, runId, viewerId);
  }
  listProjectProposals(projectSlug: string, viewerId: string | null) {
    return governance.listProjectProposals(this.ctx(), projectSlug, viewerId);
  }
  getScopedProposalView(projectSlug: string, proposalId: string, viewerId: string | null) {
    return governance.getScopedProposalView(this.ctx(), projectSlug, proposalId, viewerId);
  }
  listProjectBuildSlots(projectSlug: string, viewerId: string | null) {
    return governance.listProjectBuildSlots(this.ctx(), projectSlug, viewerId);
  }
  getScopedBuildSlotView(projectSlug: string, slotId: string, viewerId: string | null) {
    return governance.getScopedBuildSlotView(this.ctx(), projectSlug, slotId, viewerId);
  }
  listProjectPulls(projectSlug: string, viewerId: string | null) {
    return execution.listProjectPulls(this.ctx(), projectSlug, viewerId);
  }
  getScopedPullView(projectSlug: string, pullNumber: string, viewerId: string | null) {
    return execution.getScopedPullView(this.ctx(), projectSlug, pullNumber, viewerId);
  }
  listProjectReleases(projectSlug: string, viewerId: string | null) {
    return economy.listProjectReleases(this.ctx(), projectSlug, viewerId);
  }
  getScopedRelease(projectSlug: string, releaseId: string, viewerId: string | null) {
    return economy.getScopedRelease(this.ctx(), projectSlug, releaseId, viewerId);
  }
  listProjectMembers(projectSlug: string, viewerId: string | null) {
    return identity.listProjectMembers(this.ctx(), projectSlug, viewerId);
  }
  getProjectTreasury(projectSlug: string, viewerId: string | null) {
    return economy.getProjectTreasury(this.ctx(), projectSlug, viewerId);
  }
  listPublicProjectOverview(projectSlug: string, viewerId: string | null) {
    return economy.listPublicProjectOverview(this.ctx(), projectSlug, viewerId);
  }
  getPublicProjectNeedSummaries(query: import('../project-needs.js').PublicProjectNeedSummariesQuery) { return projectNeeds.getPublicProjectNeedSummaries(this.ctx(), query); }
  getProjectNeed(slug: string, id: string, viewerId: string | null) { return projectNeeds.getProjectNeed(this.ctx(), slug, id, viewerId); }
  findCreatedProjectNeed(actorId: string, slug: string, requestKey: string) { return projectNeeds.findCreatedProjectNeed(this.ctx(), actorId, slug, requestKey); }
  publishProjectNeed(actorId: string, slug: string, input: PublishProjectNeedInput) { return projectNeeds.publishProjectNeed(this.ctx(), actorId, slug, input); }
  updateProjectNeed(actorId: string, slug: string, id: string, input: UpdateProjectNeedInput) { return projectNeeds.updateProjectNeed(this.ctx(), actorId, slug, id, input); }
  setProjectNeedStatus(actorId: string, slug: string, id: string, input: SetProjectNeedStatusInput) { return projectNeeds.setProjectNeedStatus(this.ctx(), actorId, slug, id, input); }
  listProjectNeeds(slug: string, viewerId: string | null, query?: ProjectNeedsQuery) { return projectNeeds.listProjectNeeds(this.ctx(), slug, viewerId, query); }
  listPublicProjectNeeds(query?: PublicProjectNeedsQuery) { return projectNeeds.listPublicProjectNeeds(this.ctx(), query); }

  updateProjectCampaignContent(actorId: string, projectSlug: string, input: UpdateProjectCampaignContentInput) {
    return updateProjectCampaignContent(this.ctx(), actorId, projectSlug, input);
  }
  updateProjectIdentity(actorId: string, projectSlug: string, input: UpdateProjectIdentityInput) {
    return projectIdentity.updateProjectIdentity(this.ctx(), actorId, projectSlug, input);
  }
  updateProjectCategory(actorId: string, projectSlug: string, input: UpdateProjectCategoryInput) {
    return projectIdentity.updateProjectCategory(this.ctx(), actorId, projectSlug, input);
  }
  canEditProjectIdentity(actorId: string, projectSlug: string) {
    return projectIdentity.canEditProjectIdentity(this.ctx(), actorId, projectSlug);
  }
  getProjectCampaignContent(projectSlug: string, viewerId: string | null) {
    return economy.getProjectCampaignContent(this.ctx(), projectSlug, viewerId);
  }
  listOrganizationMembers(orgSlug: string, viewerId: string | null) {
    return identity.listOrganizationMembers(this.ctx(), orgSlug, viewerId);
  }
  listTreasuryLedger(projectSlug: string, viewerId: string | null) {
    return economy.listTreasuryLedger(this.ctx(), projectSlug, viewerId);
  }
}
