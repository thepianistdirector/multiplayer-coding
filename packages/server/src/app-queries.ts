import {
  DomainError,
  grantFromPlan,
  isReservedUsername,
  isValidUsername,
  normalizeUsername,
} from '@multiplayer/domain';
import { hashPassword, type MultiplayerApp } from './app.js';
import { createId, now } from './ids.js';
import type { Project, Release, User } from './models.js';
import type {
  CreateLocalUserInput,
  JamDetailView,
  JamSummary,
  OrganizationMembersView,
  ProjectBuildSlotListView,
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
  ScopedBuildSlotView,
  ScopedChannelView,
  ScopedProposalView,
  ScopedPullView,
  ScopedReleaseView,
  ScopedRunView,
  ScopedTaskView,
  TreasuryLedgerView,
} from './query-types.js';
import {
  toJamSummary,
  toProposalSummary,
  toPullSummary,
  toReleaseSummary,
  toRunSummary,
  toRunnerSummary,
  toSlotSummary,
  toTaskSummary,
} from './query-types.js';
export async function createLocalUser(
  app: MultiplayerApp,
  input: CreateLocalUserInput,
): Promise<User> {
  const id = input.id ?? createId('usr');
  const username = normalizeUsername(input.username);
  if (!isValidUsername(input.username) || isReservedUsername(input.username)) {
    throw new DomainError('INVALID_STATE', 'Invalid username');
  }
  if (
    app.db.users.some(
      (user) =>
        user.id === id ||
        user.email === input.email ||
        normalizeUsername(user.username) === username,
    )
  ) {
    throw new DomainError('CONFLICT', 'User exists');
  }
  const createdAt = now();
  const user: User = {
    id,
    email: input.email,
    username,
    displayName: input.displayName,
    passwordHash: hashPassword(input.password),
    bio: input.bio ?? `${input.displayName} on MULTIPLAYER`,
    locale: 'en',
    isPlatformAdmin: input.isPlatformAdmin === true,
    isJamHost: input.isJamHost === true,
    createdAt,
    usernameClaimedAt: createdAt,
  };
  app.db.users.push(user);
  app.db.grants.push(
    ...grantFromPlan({
      id: createId('grn'),
      source: 'personal_plan',
      planKey: 'personal_free',
      subjectType: 'user',
      subjectId: id,
      startsAt: 0,
      expiresAt: null,
    }),
  );
  return user;
}

export async function createRelease(
  app: MultiplayerApp,
  userId: string,
  projectId: string,
  input: { title: string; tag: string; body: string },
): Promise<Release> {
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
  await app.requireCap(userId, project, 'release.publish');
  const release: Release = {
    id: createId('rel'),
    projectId,
    title: input.title,
    tag: input.tag,
    body: input.body,
    createdAt: now(),
  };
  app.db.releases.push(release);
  return release;
}

export async function listPublicJams(app: MultiplayerApp): Promise<JamSummary[]> {
  return app.db.jams.map(toJamSummary);
}

export async function getJamBySlug(app: MultiplayerApp, jamSlug: string): Promise<JamDetailView> {
  const jam = app.db.jams.find((item) => item.slug === jamSlug);
  if (!jam) throw new DomainError('NOT_FOUND', 'Jam not found');
  const tracks = app.db.jamTracks
    .filter((track) => track.jamId === jam.id)
    .map((track) => ({ id: track.id, name: track.name }));
  const gallery = (await app.jamGallery(jam.id)).map((item) => ({
    id: item.id,
    title: item.title,
    demoUrl: item.demoUrl,
    averageScore: item.averageScore,
  }));
  return { jam: toJamSummary(jam), tracks, gallery };
}

export async function listActorProjects(app: MultiplayerApp, userId: string): Promise<Project[]> {
  const memberIds = new Set(
    app.db.projectMembers.filter((member) => member.userId === userId).map((member) => member.projectId),
  );
  return (await app.searchProjects(userId)).filter((project) => memberIds.has(project.id));
}

export async function listPersonalRunners(
  app: MultiplayerApp,
  userId: string,
): Promise<RunnerSummary[]> {
  return app.db.runners.filter((runner) => runner.ownerUserId === userId).map(toRunnerSummary);
}

export async function getPublicProfile(
  app: MultiplayerApp,
  username: string,
): Promise<PublicProfileView> {
  const user = app.db.users.find((item) => item.username === username);
  if (!user) throw new DomainError('NOT_FOUND', 'User not found');
  return {
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    projects: (await app.searchProjects(null)).filter((project) => project.ownerUserId === user.id),
  };
}

export async function loadProjectWorkspace(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectWorkspaceView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const channels = app.db.channels
    .filter((channel) => channel.projectId === project.id)
    .map((channel) => ({ id: channel.id, name: channel.name }));
  const members = app.db.projectMembers
    .filter((member) => member.projectId === project.id)
    .map((member) => ({
      userId: member.userId,
      role: member.role,
      sponsored: member.sponsored,
      displayName: app.db.users.find((user) => user.id === member.userId)?.displayName ?? member.userId,
    }));
  return {
    project,
    channels,
    members,
    rail: (await app.searchProjects(viewerId)).slice(0, 8),
  };
}

export async function listProjectHome(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectHomeView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const slots = app.db.buildSlots.filter((slot) => slot.projectId === project.id).map(toSlotSummary);
  const runs = app.db.runs.filter((run) => run.projectId === project.id).map(toRunSummary);
  const memberCount = app.db.projectMembers.filter((member) => member.projectId === project.id).length;
  return { project, slots, runs, memberCount };
}

export async function listProjectTasks(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectTaskListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  return { project, tasks: app.db.tasks.filter((task) => task.projectId === project.id).map(toTaskSummary) };
}

export async function getScopedChannel(
  app: MultiplayerApp,
  projectSlug: string,
  channelId: string,
  viewerId: string | null,
): Promise<ScopedChannelView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const channel = app.db.channels.find((item) => item.id === channelId && item.projectId === project.id);
  if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
  const messages = app.db.messages
    .filter((message) => message.channelId === channel.id)
    .map((message) => ({
      id: message.id,
      body: message.body,
      authorType: message.authorType,
      authorDisplayName: message.authorUserId
        ? (app.db.users.find((user) => user.id === message.authorUserId)?.displayName ?? message.authorType)
        : message.authorType,
    }));
  return { project, channel: { id: channel.id, name: channel.name }, messages };
}

export async function getScopedTaskView(
  app: MultiplayerApp,
  projectSlug: string,
  taskId: string,
  viewerId: string | null,
): Promise<ScopedTaskView> {
  const { project, task } = await app.getScopedTask(projectSlug, taskId, viewerId);
  const pledges = app.db.pledges
    .filter((pledge) => pledge.taskId === task.id)
    .map((pledge) => ({
      id: pledge.id,
      status: pledge.status,
      adapter: pledge.adapter,
      taskRevisionHash: pledge.taskRevisionHash,
    }));
  const runners = viewerId
    ? app.db.runners
        .filter((runner) => runner.ownerUserId === viewerId || runner.projectId === project.id)
        .map(toRunnerSummary)
    : [];
  return { project, task: toTaskSummary(task), pledges, runners };
}

export async function getScopedRunView(
  app: MultiplayerApp,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
): Promise<ScopedRunView> {
  const { project, run } = await app.getScopedRun(projectSlug, runId, viewerId);
  const events = app.db.runEvents
    .filter((event) => event.runId === run.id)
    .map((event) => ({ id: event.id, seq: event.seq, type: event.type, body: event.body }));
  const pullRow = run.pullRequestId
    ? (app.db.pullRequests.find((item) => item.id === run.pullRequestId) ?? null)
    : null;
  const taskRow = app.db.tasks.find((item) => item.id === run.taskId) ?? null;
  const canCancel = viewerId ? (await app.capabilitiesFor(viewerId, project)).has('run.cancel') : false;
  return {
    project,
    run: toRunSummary(run),
    events,
    pull: pullRow ? toPullSummary(pullRow) : null,
    task: taskRow ? toTaskSummary(taskRow) : null,
    canCancel,
  };
}

export async function getRunExecution(
  app: MultiplayerApp,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
): Promise<RunExecutionView> {
  const { run } = await app.getScopedRun(projectSlug, runId, viewerId);
  const lease = app.db.leases.find((item) => item.runId === run.id);
  const manifest = lease ? app.db.manifests.find((item) => item.id === lease.manifestId) : undefined;
  return {
    run: toRunSummary(run),
    lease: lease ? { id: lease.id, revokedAt: lease.revokedAt } : undefined,
    manifest: manifest ? { digest: manifest.digest, manifest: manifest.manifest } : undefined,
  };
}

export async function listProjectProposals(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectProposalListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  return {
    project,
    proposals: app.db.proposals.filter((item) => item.projectId === project.id).map(toProposalSummary),
  };
}

export async function getScopedProposalView(
  app: MultiplayerApp,
  projectSlug: string,
  proposalId: string,
  viewerId: string | null,
): Promise<ScopedProposalView> {
  const { project, proposal } = await app.getScopedProposal(projectSlug, proposalId, viewerId);
  const votes = app.db.proposalVotes
    .filter((vote) => vote.proposalId === proposal.id)
    .map((vote) => ({ proposalId: vote.proposalId, userId: vote.userId, option: vote.option }));
  const canMaintain = viewerId
    ? (await app.capabilitiesFor(viewerId, project)).has('proposal.decide')
    : false;
  return {
    project,
    proposal: toProposalSummary(proposal),
    votes,
    yes: votes.filter((vote) => vote.option === 'yes').length,
    no: votes.filter((vote) => vote.option === 'no').length,
    canMaintain,
  };
}

export async function listProjectBuildSlots(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectBuildSlotListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const slots = app.db.buildSlots.filter((slot) => slot.projectId === project.id).map(toSlotSummary);
  const active = slots.filter(
    (slot) => slot.status === 'ACTIVE' || slot.status === 'PAUSED' || slot.status === 'IN_REVIEW',
  );
  const max = (await app.projectEntitlements(project.id)).numeric.active_build_slots ?? 5;
  return { project, slots, activeCount: active.length, max };
}

export async function getScopedBuildSlotView(
  app: MultiplayerApp,
  projectSlug: string,
  slotId: string,
  viewerId: string | null,
): Promise<ScopedBuildSlotView> {
  const { project, slot } = await app.getScopedBuildSlot(projectSlug, slotId, viewerId);
  const taskRow = slot.taskId ? (app.db.tasks.find((item) => item.id === slot.taskId) ?? null) : null;
  const runs = app.db.runs
    .filter((run) => run.projectId === slot.projectId && run.taskId === slot.taskId)
    .map(toRunSummary);
  return { project, slot: toSlotSummary(slot), task: taskRow ? toTaskSummary(taskRow) : null, runs };
}

export async function listProjectPulls(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectPullListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  return {
    project,
    pulls: app.db.pullRequests.filter((item) => item.projectId === project.id).map(toPullSummary),
  };
}

export async function getScopedPullView(
  app: MultiplayerApp,
  projectSlug: string,
  pullNumber: string,
  viewerId: string | null,
): Promise<ScopedPullView> {
  const { project, pull } = await app.getScopedPull(projectSlug, pullNumber, viewerId);
  const runRow = app.db.runs.find((item) => item.pullRequestId === pull.id) ?? null;
  const events = runRow
    ? app.db.runEvents
        .filter((event) => event.runId === runRow.id)
        .map((event) => ({ id: event.id, seq: event.seq, type: event.type, body: event.body }))
    : [];
  const canReview = viewerId ? (await app.capabilitiesFor(viewerId, project)).has('pr.review') : false;
  return { project, pull: toPullSummary(pull), run: runRow ? toRunSummary(runRow) : null, events, canReview };
}

export async function listProjectReleases(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectReleaseListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  return {
    project,
    releases: app.db.releases.filter((item) => item.projectId === project.id).map(toReleaseSummary),
  };
}

export async function getScopedRelease(
  app: MultiplayerApp,
  projectSlug: string,
  releaseId: string,
  viewerId: string | null,
): Promise<ScopedReleaseView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const release = app.db.releases.find((item) => item.id === releaseId && item.projectId === project.id);
  if (!release) throw new DomainError('NOT_FOUND', 'Release not found');
  return { project, release: toReleaseSummary(release) };
}

export async function listProjectMembers(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectWorkspaceView> {
  return loadProjectWorkspace(app, projectSlug, viewerId);
}

export async function getProjectTreasury(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectTreasuryView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const account = app.db.creditAccounts.find(
    (item) => item.ownerType === 'project' && item.ownerId === project.id,
  );
  return { project, balanceMicro: account?.balanceMicro ?? 0 };
}

export async function listPublicProjectOverview(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectOverviewView> {
  const { project, tasks } = await listProjectTasks(app, projectSlug, viewerId);
  const { releases } = await listProjectReleases(app, projectSlug, viewerId);
  return { project, tasks, releases };
}

export async function listOrganizationMembers(
  app: MultiplayerApp,
  orgSlug: string,
  viewerId: string | null,
): Promise<OrganizationMembersView> {
  const org = await app.getOrganization(orgSlug, viewerId);
  const members = app.db.organizationMembers
    .filter((member) => member.organizationId === org.id)
    .map((member) => ({
      userId: member.userId,
      role: member.role,
      displayName: app.db.users.find((user) => user.id === member.userId)?.displayName ?? member.userId,
    }));
  return { org, members };
}

export async function listTreasuryLedger(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<TreasuryLedgerView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const account = app.db.creditAccounts.find(
    (item) => item.ownerType === 'project' && item.ownerId === project.id,
  );
  const entries = account
    ? app.db.ledger.filter((item) => item.accountId === account.id)
    : [];
  return { project, entries };
}
