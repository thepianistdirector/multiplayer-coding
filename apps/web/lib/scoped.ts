/**
 * Thin web wrappers over AppContract query methods. Pages must not read
 * persistence internals; both MultiplayerApp and PgApp implement these.
 */
import type { AppContract, TaskPageRequest } from '@multiplayer/server';

export type {
  ChannelSummary,
  JamGalleryItem,
  JamSummary,
  JamTrackSummary,
  MemberSummary,
  MessageSummary,
  OrgMemberSummary,
  ProposalSummary,
  TaskSummary,
  VoteSummary,
} from '@multiplayer/server';

export function listPublicJams(app: AppContract) {
  return app.listPublicJams();
}

export function getJamBySlug(app: AppContract, jamSlug: string) {
  return app.getJamBySlug(jamSlug);
}

export function listOwnJamTeams(
  app: AppContract,
  userId: string,
  jamId: string,
): Promise<Array<{ id: string; jamId: string; name: string; projectId: string }>> {
  return app.listOwnJamTeams(userId, jamId);
}

export function listActorProjects(app: AppContract, userId: string) {
  return app.listActorProjects(userId);
}

export function getPublicProfile(app: AppContract, username: string, expectedUserId?: string) {
  return expectedUserId === undefined
    ? app.getPublicProfile(username)
    : app.getPublicProfile(username, expectedUserId);
}

export function loadProjectWorkspace(
  app: AppContract,
  projectSlug: string,
  viewerId: string | null,
) {
  return app.loadProjectWorkspace(projectSlug, viewerId);
}

export function listProjectHome(app: AppContract, projectSlug: string, viewerId: string | null) {
  return app.listProjectHome(projectSlug, viewerId);
}

export function listProjectTasks(app: AppContract, projectSlug: string, viewerId: string | null) {
  return app.listProjectTasks(projectSlug, viewerId);
}

export function getScopedChannel(
  app: AppContract,
  projectSlug: string,
  channelId: string,
  viewerId: string | null,
) {
  return app.getScopedChannel(projectSlug, channelId, viewerId);
}

export function getScopedTaskView(
  app: AppContract,
  projectSlug: string,
  taskId: string,
  viewerId: string | null,
) {
  return app.getScopedTaskView(projectSlug, taskId, viewerId);
}

export function getRunExecution(
  app: AppContract,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
) {
  return app.getRunExecution(projectSlug, runId, viewerId);
}

export function listProjectProposals(
  app: AppContract,
  projectSlug: string,
  viewerId: string | null,
) {
  return app.listProjectProposals(projectSlug, viewerId);
}

export function getScopedProposalView(
  app: AppContract,
  projectSlug: string,
  proposalId: string,
  viewerId: string | null,
) {
  return app.getScopedProposalView(projectSlug, proposalId, viewerId);
}

export function listProjectMembers(
  app: AppContract,
  projectSlug: string,
  viewerId: string | null,
) {
  return app.listProjectMembers(projectSlug, viewerId);
}

export function listPublicProjectOverview(
  app: AppContract,
  projectSlug: string,
  viewerId: string | null,
) {
  return app.listPublicProjectOverview(projectSlug, viewerId);
}

export function getProjectCampaignContent(
  app: AppContract,
  projectSlug: string,
  viewerId: string | null,
): ReturnType<AppContract['getProjectCampaignContent']> {
  return app.getProjectCampaignContent(projectSlug, viewerId);
}

export function listOrganizationMembers(
  app: AppContract,
  orgSlug: string,
  viewerId: string | null,
) {
  return app.listOrganizationMembers(orgSlug, viewerId);
}

export function listProjectTaskPage(app: AppContract, projectSlug: string, viewerId: string | null, input: TaskPageRequest) {
  return app.listProjectTaskPage(projectSlug, viewerId, input);
}
