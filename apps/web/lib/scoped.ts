/**
 * The ONLY module in apps/web authorized to read `app.db`. Every helper runs
 * the authorization gate first (getPublicProject / getScoped* / getOrganization,
 * which all apply requireView) and only then reads rows scoped to the resolved
 * resource. Ola 1 replaces these raw reads with packages/db queries under RLS;
 * do not add `app.db` access anywhere else in apps/web in the meantime.
 */
import { DomainError, type ExecutionManifest } from '@multiplayer/domain';
import type { MultiplayerApp, Organization, Project } from '@multiplayer/server';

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
}

export interface MessageSummary {
  id: string;
  body: string;
  authorType: string;
  authorDisplayName: string;
}

export interface TaskSummary {
  id: string;
  title: string;
  status: string;
  revision: number;
  revisionHash: string;
  projectId: string;
  acceptanceCriteria: readonly string[];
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
  id: string;
  title: string;
  body: string;
  status: string;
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

function toTask(task: { id: string; title: string; status: string; revision: number; revisionHash: string; projectId: string; fields: { acceptanceCriteria: readonly string[] } }): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    revision: task.revision,
    revisionHash: task.revisionHash,
    projectId: task.projectId,
    acceptanceCriteria: task.fields.acceptanceCriteria,
  };
}

function toRun(run: {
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

function toSlot(slot: { id: string; title: string; status: string; taskId: string | null; projectId: string }): SlotSummary {
  return {
    id: slot.id,
    title: slot.title,
    status: slot.status,
    taskId: slot.taskId,
    projectId: slot.projectId,
  };
}

function toPull(pull: { id: string; number: number; title: string; draft: boolean; state: string; htmlUrl: string }): PullSummary {
  return {
    id: pull.id,
    number: pull.number,
    title: pull.title,
    draft: pull.draft,
    state: pull.state,
    htmlUrl: pull.htmlUrl,
  };
}

function toProposal(proposal: { id: string; title: string; body: string; status: string }): ProposalSummary {
  return { id: proposal.id, title: proposal.title, body: proposal.body, status: proposal.status };
}

function toRelease(release: { id: string; title: string; tag: string; body: string }): ReleaseSummary {
  return { id: release.id, title: release.title, tag: release.tag, body: release.body };
}

function toRunner(runner: { id: string; name: string; status: string; ownership: string }): RunnerSummary {
  return { id: runner.id, name: runner.name, status: runner.status, ownership: runner.ownership };
}

export function listPublicJams(app: MultiplayerApp): JamSummary[] {
  return app.db.jams.map((jam) => ({
    id: jam.id,
    slug: jam.slug,
    name: jam.name,
    description: jam.description,
    startsAt: jam.startsAt,
    endsAt: jam.endsAt,
  }));
}

export function getJamBySlug(
  app: MultiplayerApp,
  jamSlug: string,
): { jam: JamSummary; tracks: JamTrackSummary[]; gallery: JamGalleryItem[] } {
  const jam = app.db.jams.find((item) => item.slug === jamSlug);
  if (!jam) throw new DomainError('NOT_FOUND', 'Jam not found');
  const tracks = app.db.jamTracks.filter((track) => track.jamId === jam.id).map((track) => ({
    id: track.id,
    name: track.name,
  }));
  const gallery = app.jamGallery(jam.id).map((item) => ({
    id: item.id,
    title: item.title,
    demoUrl: item.demoUrl,
    averageScore: item.averageScore,
  }));
  return {
    jam: {
      id: jam.id,
      slug: jam.slug,
      name: jam.name,
      description: jam.description,
      startsAt: jam.startsAt,
      endsAt: jam.endsAt,
    },
    tracks,
    gallery,
  };
}

export function listActorProjects(app: MultiplayerApp, userId: string): Project[] {
  const memberIds = new Set(
    app.db.projectMembers.filter((member) => member.userId === userId).map((member) => member.projectId),
  );
  return app.searchProjects(userId).filter((project) => memberIds.has(project.id));
}

export function listPersonalRunners(app: MultiplayerApp, userId: string): RunnerSummary[] {
  return app.db.runners.filter((runner) => runner.ownerUserId === userId).map(toRunner);
}

export function getPublicProfile(
  app: MultiplayerApp,
  username: string,
): { username: string; displayName: string; bio: string; projects: Project[] } {
  const user = app.db.users.find((item) => item.username === username);
  if (!user) throw new DomainError('NOT_FOUND', 'User not found');
  return {
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    projects: app.searchProjects(null).filter((project) => project.ownerUserId === user.id),
  };
}

export function loadProjectWorkspace(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; channels: ChannelSummary[]; members: MemberSummary[]; rail: Project[] } {
  const project = app.getPublicProject(projectSlug, viewerId);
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
    rail: app.searchProjects(viewerId).slice(0, 8),
  };
}

export function listProjectHome(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; slots: SlotSummary[]; runs: RunSummary[]; memberCount: number } {
  const project = app.getPublicProject(projectSlug, viewerId);
  const slots = app.db.buildSlots.filter((slot) => slot.projectId === project.id).map(toSlot);
  const runs = app.db.runs.filter((run) => run.projectId === project.id).map(toRun);
  const memberCount = app.db.projectMembers.filter((member) => member.projectId === project.id).length;
  return { project, slots, runs, memberCount };
}

export function listProjectTasks(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; tasks: TaskSummary[] } {
  const project = app.getPublicProject(projectSlug, viewerId);
  return { project, tasks: app.db.tasks.filter((task) => task.projectId === project.id).map(toTask) };
}

export function getScopedChannel(
  app: MultiplayerApp,
  projectSlug: string,
  channelId: string,
  viewerId: string | null,
): { project: Project; channel: ChannelSummary; messages: MessageSummary[] } {
  const project = app.getPublicProject(projectSlug, viewerId);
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

export function getScopedTaskView(
  app: MultiplayerApp,
  projectSlug: string,
  taskId: string,
  viewerId: string | null,
): { project: Project; task: TaskSummary; pledges: PledgeSummary[]; runners: RunnerSummary[] } {
  const { project, task } = app.getScopedTask(projectSlug, taskId, viewerId);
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
        .map(toRunner)
    : [];
  return { project, task: toTask(task), pledges, runners };
}

export function getScopedRunView(
  app: MultiplayerApp,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
): {
  project: Project;
  run: RunSummary;
  events: RunEventSummary[];
  pull: PullSummary | null;
  task: TaskSummary | null;
  canCancel: boolean;
} {
  const { project, run } = app.getScopedRun(projectSlug, runId, viewerId);
  const events = app.db.runEvents
    .filter((event) => event.runId === run.id)
    .map((event) => ({ id: event.id, seq: event.seq, type: event.type, body: event.body }));
  const pullRow = run.pullRequestId
    ? (app.db.pullRequests.find((item) => item.id === run.pullRequestId) ?? null)
    : null;
  const taskRow = app.db.tasks.find((item) => item.id === run.taskId) ?? null;
  const canCancel = viewerId ? app.capabilitiesFor(viewerId, project).has('run.cancel') : false;
  return {
    project,
    run: toRun(run),
    events,
    pull: pullRow ? toPull(pullRow) : null,
    task: taskRow ? toTask(taskRow) : null,
    canCancel,
  };
}

export function getRunExecution(
  app: MultiplayerApp,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
): {
  run: RunSummary;
  lease: { id: string } | undefined;
  manifest: { digest: string; manifest: ExecutionManifest } | undefined;
} {
  const { run } = app.getScopedRun(projectSlug, runId, viewerId);
  const lease = app.db.leases.find((item) => item.runId === run.id);
  const manifest = lease ? app.db.manifests.find((item) => item.id === lease.manifestId) : undefined;
  return {
    run: toRun(run),
    lease: lease ? { id: lease.id } : undefined,
    manifest: manifest ? { digest: manifest.digest, manifest: manifest.manifest } : undefined,
  };
}

export function listProjectProposals(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; proposals: ProposalSummary[] } {
  const project = app.getPublicProject(projectSlug, viewerId);
  return { project, proposals: app.db.proposals.filter((item) => item.projectId === project.id).map(toProposal) };
}

export function getScopedProposalView(
  app: MultiplayerApp,
  projectSlug: string,
  proposalId: string,
  viewerId: string | null,
): {
  project: Project;
  proposal: ProposalSummary;
  votes: VoteSummary[];
  yes: number;
  no: number;
  canMaintain: boolean;
} {
  const { project, proposal } = app.getScopedProposal(projectSlug, proposalId, viewerId);
  const votes = app.db.proposalVotes
    .filter((vote) => vote.proposalId === proposal.id)
    .map((vote) => ({ proposalId: vote.proposalId, userId: vote.userId, option: vote.option }));
  const canMaintain = viewerId ? app.capabilitiesFor(viewerId, project).has('proposal.decide') : false;
  return {
    project,
    proposal: toProposal(proposal),
    votes,
    yes: votes.filter((vote) => vote.option === 'yes').length,
    no: votes.filter((vote) => vote.option === 'no').length,
    canMaintain,
  };
}

export function listProjectBuildSlots(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; slots: SlotSummary[]; activeCount: number; max: number } {
  const project = app.getPublicProject(projectSlug, viewerId);
  const slots = app.db.buildSlots.filter((slot) => slot.projectId === project.id).map(toSlot);
  const active = slots.filter(
    (slot) => slot.status === 'ACTIVE' || slot.status === 'PAUSED' || slot.status === 'IN_REVIEW',
  );
  const max = app.projectEntitlements(project.id).numeric.active_build_slots ?? 5;
  return { project, slots, activeCount: active.length, max };
}

export function getScopedBuildSlotView(
  app: MultiplayerApp,
  projectSlug: string,
  slotId: string,
  viewerId: string | null,
): { project: Project; slot: SlotSummary; task: TaskSummary | null; runs: RunSummary[] } {
  const { project, slot } = app.getScopedBuildSlot(projectSlug, slotId, viewerId);
  const taskRow = slot.taskId ? (app.db.tasks.find((item) => item.id === slot.taskId) ?? null) : null;
  const runs = app.db.runs
    .filter((run) => run.projectId === slot.projectId && run.taskId === slot.taskId)
    .map(toRun);
  return { project, slot: toSlot(slot), task: taskRow ? toTask(taskRow) : null, runs };
}

export function listProjectPulls(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; pulls: PullSummary[] } {
  const project = app.getPublicProject(projectSlug, viewerId);
  return { project, pulls: app.db.pullRequests.filter((item) => item.projectId === project.id).map(toPull) };
}

export function getScopedPullView(
  app: MultiplayerApp,
  projectSlug: string,
  pullNumber: string,
  viewerId: string | null,
): {
  project: Project;
  pull: PullSummary;
  run: RunSummary | null;
  events: RunEventSummary[];
  canReview: boolean;
} {
  const { project, pull } = app.getScopedPull(projectSlug, pullNumber, viewerId);
  const runRow = app.db.runs.find((item) => item.pullRequestId === pull.id) ?? null;
  const events = runRow
    ? app.db.runEvents
        .filter((event) => event.runId === runRow.id)
        .map((event) => ({ id: event.id, seq: event.seq, type: event.type, body: event.body }))
    : [];
  const canReview = viewerId ? app.capabilitiesFor(viewerId, project).has('pr.review') : false;
  return { project, pull: toPull(pull), run: runRow ? toRun(runRow) : null, events, canReview };
}

export function listProjectReleases(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; releases: ReleaseSummary[] } {
  const project = app.getPublicProject(projectSlug, viewerId);
  return { project, releases: app.db.releases.filter((item) => item.projectId === project.id).map(toRelease) };
}

export function getScopedRelease(
  app: MultiplayerApp,
  projectSlug: string,
  releaseId: string,
  viewerId: string | null,
): { project: Project; release: ReleaseSummary } {
  const project = app.getPublicProject(projectSlug, viewerId);
  const release = app.db.releases.find((item) => item.id === releaseId && item.projectId === project.id);
  if (!release) throw new DomainError('NOT_FOUND', 'Release not found');
  return { project, release: toRelease(release) };
}

export function listProjectMembers(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; channels: ChannelSummary[]; members: MemberSummary[]; rail: Project[] } {
  return loadProjectWorkspace(app, projectSlug, viewerId);
}

export function getProjectTreasury(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; balanceMicro: number } {
  const project = app.getPublicProject(projectSlug, viewerId);
  const account = app.db.creditAccounts.find(
    (item) => item.ownerType === 'project' && item.ownerId === project.id,
  );
  return { project, balanceMicro: account?.balanceMicro ?? 0 };
}

export function listPublicProjectOverview(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): { project: Project; tasks: TaskSummary[]; releases: ReleaseSummary[] } {
  const { project, tasks } = listProjectTasks(app, projectSlug, viewerId);
  const { releases } = listProjectReleases(app, projectSlug, viewerId);
  return { project, tasks, releases };
}

export function listOrganizationMembers(
  app: MultiplayerApp,
  orgSlug: string,
  viewerId: string | null,
): { org: Organization; members: OrgMemberSummary[] } {
  const org = app.getOrganization(orgSlug, viewerId);
  const members = app.db.organizationMembers
    .filter((member) => member.organizationId === org.id)
    .map((member) => ({
      userId: member.userId,
      role: member.role,
      displayName: app.db.users.find((user) => user.id === member.userId)?.displayName ?? member.userId,
    }));
  return { org, members };
}
