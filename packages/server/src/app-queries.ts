import { mentionsForMessage } from './message-mentions.js';
import { getScopedChannelMetadata } from './channel-history-file.js';
import { parseProfileDetailsPatch } from './profile-details.js';
import { canReadTaskPublication, getTaskPublicationSummary, reviewedTaskHash, publicationForProposal, publicationIsPublic, requireProposalPublicationVisible, requireTaskPublicationVisible } from './task-publications.js';
import {
  DomainError,
  grantFromPlan,
  isReservedUsername,
  isValidUsername,
  normalizeUsername,
} from '@multiplayer/domain';
import { hashPassword, type MultiplayerApp } from './app.js';
import { isPlaceholderEmail, isTransportSafeEmail, normalizeEmail } from './auth/constants.js';
import { createId, now } from './ids.js';
import {
  publicUser,
  type JamTeam,
  type Project,
  type Release,
  type StoredUser,
  type User,
} from './models.js';
import type {
  CreateLocalUserInput,
  SeedUserInput,
  JamDetailView,
  JamSummary,
  OrganizationMembersView,
  ProjectBuildSlotListView,
  ProjectCampaignContentView,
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
import { resolveProjectCampaignContent } from './project-campaign.js';
import { createTaskWorkBrief, type TaskWorkBrief } from './task-work-brief.js';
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
import { defaultBio } from './default-bio.js';
export async function createSeedUser(app: MultiplayerApp, input: SeedUserInput): Promise<User> {
  const user = await createLocalUser(app, input);
  // Applied after creation rather than through createLocalUser, which no longer
  // takes privilege fields at all.
  const row = app.db.users.find((item) => item.id === user.id);
  if (!row) throw new DomainError('NOT_FOUND', 'User not found');
  row.isPlatformAdmin = input.isPlatformAdmin === true;
  row.isJamHost = input.isJamHost === true;
  return publicUser(row);
}

export async function createLocalUser(
  app: MultiplayerApp,
  input: CreateLocalUserInput,
): Promise<User> {
  const id = input.id ?? createId('usr');
  const username = normalizeUsername(input.username);
  if (!isValidUsername(input.username) || isReservedUsername(input.username)) {
    throw new DomainError('INVALID_STATE', 'Invalid username');
  }
  // Canonical, lowercased email storage: Wave-2 auth matches case-insensitively
  // (magic link, OAuth email link), so two case-variant rows would be two
  // accounts on one mailbox and sign-in would pick between them arbitrarily.
  const email = normalizeEmail(input.email);
  if (isPlaceholderEmail(email) || !isTransportSafeEmail(email)) {
    throw new DomainError('INVALID_STATE', 'Invalid email');
  }
  if (
    app.db.users.some(
      (user) =>
        user.id === id ||
        user.email.toLowerCase() === email ||
        normalizeUsername(user.username) === username,
    )
  ) {
    throw new DomainError('CONFLICT', 'User exists');
  }
  const createdAt = now();
  const user: StoredUser = {
    id,
    email,
    username,
    displayName: input.displayName,
    passwordHash: hashPassword(input.password),
    bio: input.bio ?? defaultBio(input.displayName),
    locale: 'en',
    isPlatformAdmin: false,
    isJamHost: false,
    createdAt,
    usernameClaimedAt: createdAt,
    // Explicitly null rather than absent. Postgres returns null here, and leaving
    // it undefined made `'emailVerifiedAt' in user` and JSON round-trips differ by
    // backend for a field the auth model now branches on.
    emailVerifiedAt: null,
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
  return publicUser(user);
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

export async function listOwnJamTeams(
  app: MultiplayerApp,
  userId: string,
  jamId: string,
): Promise<JamTeam[]> {
  if (!app.db.jams.some((jam) => jam.id === jamId)) {
    throw new DomainError('NOT_FOUND', 'Jam not found');
  }
  const user = app.db.users.find((item) => item.id === userId);
  if (!user) throw new DomainError('NOT_FOUND', 'User not found');
  const seenProjects = new Set<string>();
  return app.db.jamTeams
    .filter((team) => team.jamId === jamId && team.name === `${user.username}-team`)
    .sort((left, right) => left.id.localeCompare(right.id))
    .filter((team) => {
      if (seenProjects.has(team.projectId)) return false;
      seenProjects.add(team.projectId);
      return true;
    });
}

export async function listActorProjects(app: MultiplayerApp, userId: string): Promise<Project[]> {
  const memberIds = new Set(
    app.db.projectMembers
      .filter((member) => member.userId === userId)
      .map((member) => member.projectId),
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
  expectedUserId?: string,
): Promise<PublicProfileView> {
  const user = app.db.users.find((item) => item.username === username);
  if (!user || (expectedUserId !== undefined && user.id !== expectedUserId)) {
    throw new DomainError('NOT_FOUND', 'User not found');
  }
  const details = app.db.profileDetails.find(row => row.userId === user.id);
  const parsed = parseProfileDetailsPatch({ skills: details?.skills ?? [], links: details?.links ?? [] });
  return {
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    skills: parsed.skills!,
    links: parsed.links!,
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
      displayName:
        app.db.users.find((user) => user.id === member.userId)?.displayName ?? member.userId,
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
  const slots = app.db.buildSlots
    .filter((slot) => slot.projectId === project.id)
    .map(toSlotSummary);
  const runs = app.db.runs.filter((run) => run.projectId === project.id).map(toRunSummary);
  const memberCount = app.db.projectMembers.filter(
    (member) => member.projectId === project.id,
  ).length;
  return { project, slots, runs, memberCount };
}

export async function listProjectTasks(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectTaskListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const rows = app.db.tasks.filter((task) => task.projectId === project.id);
  const visibility = await Promise.all(rows.map((task) => canReadTaskPublication(app, project, task, viewerId)));
  return {
    project,
    tasks: rows.filter((_task, index) => visibility[index]).map((task) => ({
      ...toTaskSummary(task, app.db.users.find((user) => user.id === task.claim?.userId)?.displayName),
      publication: getTaskPublicationSummary(app.db, task),
    })),
  };
}

export async function getScopedChannel(
  app: MultiplayerApp,
  projectSlug: string,
  channelId: string,
  viewerId: string | null,
): Promise<ScopedChannelView> {
  const {project,channel}=await getScopedChannelMetadata(app,projectSlug,channelId,viewerId);
  const messages = app.db.messages
    .filter((message) => message.projectId === project.id && message.channelId === channel.id && !message.threadRootId && message.deletedAt === null)
    .map((message) => ({
      id: message.id,
      body: message.body,
      mentions: mentionsForMessage(app.db,message),
      createdAt: message.createdAt,
      authorType: message.authorType,
      authorDisplayName: message.authorUserId
        ? (app.db.users.find((user) => user.id === message.authorUserId)?.displayName ??
          message.authorType)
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
  await requireTaskPublicationVisible(app, project, task, viewerId);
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
  return {
    project,
    task: Object.assign(toTaskSummary(task, app.db.users.find((user) => user.id === task.claim?.userId)?.displayName), { publication: getTaskPublicationSummary(app.db, task) }),
    pledges,
    runners,
  };
}

export async function getTaskWorkBrief(
  app: MultiplayerApp,
  projectSlug: string,
  taskId: string,
  viewerId: string | null,
): Promise<TaskWorkBrief> {
  const { project, task } = await app.getScopedTask(projectSlug, taskId, viewerId);
  await requireTaskPublicationVisible(app, project, task, viewerId);
  const repository = await app.getProjectRepositoryConnection(projectSlug, viewerId);
  return createTaskWorkBrief(project, task, app.db.users.find((user) => user.id === task.claim?.userId)?.displayName, getTaskPublicationSummary(app.db, task), repository, await reviewedTaskHash(app.db, task), app.db.questGauntletSettings.find((item) => item.taskId === task.id)?.settings ?? null);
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
  const canCancel = viewerId
    ? (await app.capabilitiesFor(viewerId, project)).has('run.cancel')
    : false;
  return {
    project,
    run: toRunSummary(run),
    events,
    pull: pullRow ? toPullSummary(pullRow) : null,
    task: taskRow && (await canReadTaskPublication(app, project, taskRow, viewerId)) ? toTaskSummary(taskRow, app.db.users.find((user) => user.id === taskRow.claim?.userId)?.displayName) : null,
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
  const manifest = lease
    ? app.db.manifests.find((item) => item.id === lease.manifestId)
    : undefined;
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
  const maintainer = viewerId !== null && (await app.capabilitiesFor(viewerId, project)).has('task.create');
  return {
    project,
    proposals: app.db.proposals
      .filter((item) => item.projectId === project.id)
      .filter((item) => { const publication = publicationForProposal(app.db, item.id); return maintainer || !publication || publicationIsPublic(publication); })
      .map(toProposalSummary),
  };
}

export async function getScopedProposalView(
  app: MultiplayerApp,
  projectSlug: string,
  proposalId: string,
  viewerId: string | null,
): Promise<ScopedProposalView> {
  const { project, proposal } = await app.getScopedProposal(projectSlug, proposalId, viewerId);
  await requireProposalPublicationVisible(app, project, proposal, viewerId);
  const votes = app.db.proposalVotes
    .filter((vote) => vote.proposalId === proposal.id)
    .map((vote) => ({ proposalId: vote.proposalId, userId: vote.userId, option: vote.option }));
  const options = app.db.proposalOptions
    .filter((option) => option.proposalId === proposal.id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((option) => ({
      id: option.id,
      key: option.key,
      label: option.label,
      explanation: option.explanation,
      estimatedTokens:
        option.estimatedTokenMin === null || option.estimatedTokenMax === null
          ? null
          : {
              min: option.estimatedTokenMin,
              max: option.estimatedTokenMax,
              basis: option.estimateBasis ?? '',
              provenance: option.estimateProvenance ?? '',
            },
      estimatedDeveloperMinutes:
        option.estimatedDeveloperMinutesMin === null ||
        option.estimatedDeveloperMinutesMax === null ||
        option.developerEstimateBasis === null ||
        option.developerEstimateProvenance === null
          ? null
          : {
              min: option.estimatedDeveloperMinutesMin,
              max: option.estimatedDeveloperMinutesMax,
              basis: option.developerEstimateBasis,
              provenance: option.developerEstimateProvenance,
            },
      risks: option.risks,
      sortOrder: option.sortOrder,
    }));
  const weights = new Map(
    proposal.voteSnapshot.map((snapshot) => [snapshot.userId, snapshot.totalWeight]),
  );
  const ballotWeight = (userId: string) =>
    proposal.pollMode === 'LEGACY_EQUAL' ? 1 : (weights.get(userId) ?? 0);
  const weightedTallies = options.map((option) => {
    const ballots = votes.filter((vote) => vote.option === option.key);
    return {
      optionKey: option.key,
      ballots: ballots.length,
      weight: ballots.reduce((sum, vote) => sum + ballotWeight(vote.userId), 0),
    };
  });
  const highestWeight = Math.max(0, ...weightedTallies.map((tally) => tally.weight));
  const leadingOptionKeys = weightedTallies
    .filter((tally) => tally.weight === highestWeight && highestWeight > 0)
    .map((tally) => tally.optionKey);
  const weightedOutcome = {
    kind: (highestWeight === 0 ? 'NO_VOTES' : leadingOptionKeys.length === 1 ? 'WINNER' : 'TIE') as
      | 'NO_VOTES'
      | 'WINNER'
      | 'TIE',
    optionKeys: leadingOptionKeys,
    weight: highestWeight,
  };
  const viewerCapabilities = viewerId ? await app.capabilitiesFor(viewerId, project) : null;
  const canMaintain = viewerCapabilities?.has('proposal.decide') ?? false;
  return {
    project,
    publicationId: app.db.taskPublications.find((entry) => entry.proposalId === proposal.id)?.id ?? null,
    proposal: toProposalSummary(proposal),
    options,
    votes,
    yes: votes.filter((vote) => vote.option === 'yes').length,
    no: votes.filter((vote) => vote.option === 'no').length,
    weightedTallies,
    weightedOutcome,
    totalVotes: votes.length,
    totalWeight: weightedTallies.reduce((sum, tally) => sum + tally.weight, 0),
    currentViewerWeight:
      viewerId === null
        ? null
        : proposal.pollMode === 'LEGACY_EQUAL'
          ? viewerCapabilities?.has('channel.write')
            ? 1
            : null
          : (proposal.voteSnapshot.find((item) => item.userId === viewerId)?.totalWeight ?? null),
    canMaintain,
  };
}

export async function listProjectBuildSlots(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectBuildSlotListView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const slots = app.db.buildSlots
    .filter((slot) => slot.projectId === project.id)
    .map(toSlotSummary);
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
  const taskRow = slot.taskId
    ? (app.db.tasks.find((item) => item.id === slot.taskId) ?? null)
    : null;
  const runs = app.db.runs
    .filter((run) => run.projectId === slot.projectId && run.taskId === slot.taskId)
    .map(toRunSummary);
  return {
    project,
    slot: toSlotSummary(slot),
    task: taskRow && (await canReadTaskPublication(app, project, taskRow, viewerId)) ? toTaskSummary(taskRow, app.db.users.find((user) => user.id === taskRow.claim?.userId)?.displayName) : null,
    runs,
  };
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
  const canReview = viewerId
    ? (await app.capabilitiesFor(viewerId, project)).has('pr.review')
    : false;
  return {
    project,
    pull: toPullSummary(pull),
    run: runRow ? toRunSummary(runRow) : null,
    events,
    canReview,
  };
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
  const release = app.db.releases.find(
    (item) => item.id === releaseId && item.projectId === project.id,
  );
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

export async function getProjectCampaignContent(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectCampaignContentView> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const metadata = app.db.projectCampaignContents.find((item) => item.projectId === project.id);
  return resolveProjectCampaignContent(
    project,
    {
      coverAltText: metadata?.coverAltText,
      links: metadata?.links,
      storySections: metadata?.storySections,
    },
    app.adapters.storage,
  );
}

export async function listOrganizationMembers(
  app: MultiplayerApp,
  orgSlug: string,
  viewerId: string | null,
): Promise<OrganizationMembersView> {
  const org = await app.getOrganization(orgSlug, viewerId);
  const members = app.db.organizationMembers
    .filter((member) => member.organizationId === org.id)
    .map((member) => {
      const profile = app.db.users.find((user) => user.id === member.userId);
      return {
        userId: member.userId,
        role: member.role,
        displayName: profile?.displayName ?? member.userId,
        username: profile?.username || null,
      };
    });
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
  const entries = account ? app.db.ledger.filter((item) => item.accountId === account.id) : [];
  return { project, entries };
}
