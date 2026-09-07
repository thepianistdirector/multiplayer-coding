import { canConvertProposalDecision } from '../../../../../lib/proposal-task';
import { publicationAllowsVoting } from '../../../../../lib/task-publication-web';
import { decideAction } from './decision-actions';
import { toTaskAction } from './task-actions';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { capabilitiesForProjectRole, isDomainError, type ProjectRole } from '@multiplayer/domain';
import { ProposalDetailView } from '../../../../../components/tanduna/ProposalDetailView';
import { optionLabel, type PollPhase } from '../../../../../components/tanduna/PollOptions';
import { formatMoment, pollWeightTag, sortPollRoster, type PollStandingState } from '../../../../../components/tanduna/PollPolicy';
import { humanize, plural, roleLabel } from '../../../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { POLICY_ROLES, isEqualWeightPolicy } from '../../../../../lib/poll-form';
import {
  displayPollAdvisory,
  displayPollPolicy,
  displayPollRoster,
  displayProposalOption,
  displayProposalOutcome,
  displayProposalTally,
  displayVoterSnapshot,
  type ProposalDetailDisplay,
} from '../../../../../lib/proposal-detail-display';
import {
  hasLongProposalContent,
  maintainerDecisionNote,
  proposalAnchors,
  proposalNextStep,
  publicationBoxText,
} from '../../../../../lib/proposal-presentation';
import { getScopedProposalView, loadProjectWorkspace } from '../../../../../lib/scoped';
import { taskPlanDisplay } from '../../../../../lib/task-plan-display';

function proposalPath(slug: string, proposalId: string): string {
  return `/p/${slug}/proposals/${proposalId}`;
}

/** After the server accepts a change the screen must show it: this proposal, the list, and the overview counts. */
function refreshProposal(slug: string, proposalId: string): void {
  revalidatePath(proposalPath(slug, proposalId));
  revalidatePath(`/p/${slug}/proposals`);
  revalidatePath(`/p/${slug}`);
}

/** The proposal moved on since the page loaded: already opened or decided, or the option no longer exists. */
function isStaleError(error: unknown): boolean {
  return isDomainError(error) && (error.code === 'INVALID_STATE' || error.code === 'INVALID_INPUT');
}

async function castBallotAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const proposalId = String(formData.get('proposalId'));
  const option = formData.get('option');
  const path = proposalPath(slug, proposalId);
  if (typeof option !== 'string' || option.length === 0) redirect(`${path}?notice=choose`);
  try {
    // Replaces any earlier ballot by this member; eligibility is the server's decision.
    await loadOrNotFound(() => app.vote(user.id, proposalId, option));
  } catch (error) {
    if (isStaleError(error)) redirect(`${path}?notice=changed`);
    throw error;
  }
  await saveApp(app);
  refreshProposal(slug, proposalId);
}

async function openVotingAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const proposalId = String(formData.get('proposalId'));
  try {
    await loadOrNotFound(() => app.openVote(user.id, proposalId));
  } catch (error) {
    if (isStaleError(error)) redirect(`${proposalPath(slug, proposalId)}?notice=changed`);
    throw error;
  }
  await saveApp(app);
  refreshProposal(slug, proposalId);
}



/** Above this many frozen tasks the maintainer link list closes into a disclosure after the actions. */
const LONG_TASK_LIST = 6;

const DECISION_LINE: Record<string, string> = {
  DRAFT: 'Draft.',
  DISCUSSION: 'None yet.',
  VOTING: 'None yet.',
  DECIDED_APPROVED: 'Approved by a maintainer.',
  DECIDED_REJECTED: 'Rejected by a maintainer.',
  DEFERRED: 'Deferred.',
  IMPLEMENTING: 'Approved. Work under way.',
  DELIVERED: 'Approved and delivered.',
  SUPERSEDED: 'Superseded.',
  CANCELLED: 'Cancelled.',
};

/** Statuses with a recorded outcome; only these show the Outcome box above the body. */
const RECORDED = new Set(['DECIDED_APPROVED', 'DECIDED_REJECTED', 'DEFERRED', 'IMPLEMENTING', 'DELIVERED', 'SUPERSEDED', 'CANCELLED']);
const APPROVED = new Set(['DECIDED_APPROVED', 'IMPLEMENTING', 'DELIVERED']);

/**
 * Poll detail. The server does the scoped reads, the capability and standing
 * computations and owns every mutation; it then projects exactly the displayed
 * values into plain data and hands them, with the action references, to one
 * synchronous client view. The page order, labels, forms and disclosure defaults
 * are those of the accepted R2 design; the page never claims success before the
 * authoritative response.
 */
export default async function ProposalPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; proposalId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, proposalId } = await params;
  const query = await searchParams;
  const notice = Array.isArray(query.notice) ? query.notice[0] : query.notice;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const {
    project,
    proposal,
    options,
    votes,
    weightedTallies,
    weightedOutcome,
    totalVotes,
    totalWeight,
    currentViewerWeight,
    canMaintain,
    publicationId,
  } = await loadOrNotFound(() => getScopedProposalView(app, projectSlug, proposalId, viewerId));
  // Same viewer scope as the layout: member names and roles for the roster and the viewer's own standing.
  const { channels, members } = await loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, viewerId));

  const publication = publicationId ? await loadOrNotFound(() => app.getTaskPublication(projectSlug, publicationId, viewerId)) : null;
  const status = proposal.status;
  const approvedOption = options.find((option) => option.key === proposal.approvedOptionKey);
  const phase: PollPhase =
    status === 'DRAFT' || status === 'DISCUSSION' ? 'before' : status === 'VOTING' ? 'open' : 'closed';
  // Opened before weighted polls existed: ballots count 1 each and no roster was ever frozen.
  const legacyNoRoster = proposal.pollMode === 'LEGACY_EQUAL' && proposal.voteOpenedAt === null && phase !== 'before';
  const equalPolicy = isEqualWeightPolicy(proposal.pollPolicy);
  const equalBallots = legacyNoRoster || equalPolicy;
  const hasVotingRole = (role: string) => capabilitiesForProjectRole(role as ProjectRole).has('channel.write');
  const eligibleRoleLabels = POLICY_ROLES.filter(hasVotingRole).map(roleLabel);
  const votingMembersNow = members.filter((member) => hasVotingRole(member.role)).length;
  const names = new Map(members.map((member) => [member.userId, member.displayName] as const));
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  const viewerBallot = viewerId ? (votes.find((vote) => vote.userId === viewerId)?.option ?? null) : null;
  const viewerBallotLabel = viewerBallot ? optionLabel(options, viewerBallot) : null;
  const viewerEntry = viewerId ? (proposal.voteSnapshot.find((entry) => entry.userId === viewerId) ?? null) : null;
  const recommendedKey = proposal.advisory?.recommendedOptionKey ?? null;
  const weightTag = pollWeightTag({ legacyNoRoster, equal: equalPolicy });
  const canEditAnalysis =
    !publicationId && status === 'DISCUSSION' &&
    viewerId !== null &&
    (proposal.authorUserId === viewerId || canMaintain);

  const standing: PollStandingState = !user
    ? { kind: 'anonymous' }
    : phase === 'open' && currentViewerWeight !== null
      ? { kind: 'can-vote', weight: currentViewerWeight, entry: viewerEntry ? displayVoterSnapshot(viewerEntry) : null, equalBallots }
      : !membership
        ? { kind: 'not-member' }
        : !hasVotingRole(membership.role)
          ? { kind: 'role-excluded', role: membership.role }
          : phase === 'before'
            ? { kind: 'eligible-when-opens', role: membership.role }
            : phase === 'open'
              ? { kind: 'not-in-roster', openedAt: proposal.voteOpenedAt }
              : { kind: 'closed' };

  const phaseLine =
    phase === 'before'
      ? status === 'DRAFT' ? 'Draft' : 'In discussion'
      : phase === 'open'
        ? `Voting${proposal.voteOpenedAt !== null ? ` since ${formatMoment(proposal.voteOpenedAt)}` : ' open'} · ${plural(totalVotes, 'ballot')}`
        : `${humanize(status)} · ${plural(totalVotes, 'ballot')}`;

  // Next step from saved status and the actual scoped publication only; approval alone never means published.
  const nextStep = proposalNextStep({ status, publicationStatus: publication?.status ?? null, slug: project.slug });
  const anchors = proposalAnchors({
    phase,
    long: hasLongProposalContent({ body: proposal.body, hasPublication: publication !== null }),
    hasPublication: publication !== null,
  });
  const longTaskList = publication !== null && publication.request.snapshot.tasks.length > LONG_TASK_LIST;
  // Gates computed here, on the server, and passed as booleans.
  const votingCanOpen = status === 'DISCUSSION' && publicationAllowsVoting(publication);
  const canConvert = canConvertProposalDecision(proposal, options);
  const recorded = RECORDED.has(status);
  const decisionNote = maintainerDecisionNote({ status, hasPublication: publication !== null, votingCanOpen });
  // The disclosure opens by itself only when a maintainer act is due now.
  const decisionOpen = status === 'VOTING' || (status === 'DECIDED_APPROVED' && !publication);
  const publicationOptionLabel = publication ? optionLabel(options, publication.optionKey) : null;
  // Roster order and frozen-at text are fixed here, on the server, with the presenter's own
  // comparator and the explicit-locale formatter, so the browser locale cannot change either.
  const snapshot = proposal.voteSnapshot.map(displayVoterSnapshot);
  const roster = displayPollRoster({
    ordered: sortPollRoster(snapshot, names),
    names,
    frozenAt: proposal.voteOpenedAt !== null ? formatMoment(proposal.voteOpenedAt) : null,
  });

  const display: ProposalDetailDisplay = {
    project: { slug: project.slug, name: project.name },
    proposal: {
      id: proposal.id,
      title: proposal.title,
      revision: proposal.revision,
      body: proposal.body,
      status,
      legacyEqual: proposal.pollMode === 'LEGACY_EQUAL',
    },
    notice: notice ?? null,
    phase,
    phaseLine,
    weightTag,
    advisory: proposal.advisory ? displayPollAdvisory(proposal.advisory) : null,
    recommendedLabel: proposal.advisory ? optionLabel(options, proposal.advisory.recommendedOptionKey) : null,
    recommendedKey,
    recorded,
    decisionLine: DECISION_LINE[status] ?? humanize(status),
    showApproved: APPROVED.has(status),
    approvedOption: approvedOption
      ? { key: approvedOption.key, label: approvedOption.label, explanation: approvedOption.explanation }
      : null,
    next:
      nextStep.kind === 'published'
        ? { text: nextStep.text, href: nextStep.href, label: nextStep.label }
        : { text: nextStep.text, href: null, label: null },
    anchors,
    options: options.map(displayProposalOption),
    tallies: weightedTallies.map(displayProposalTally),
    outcome: displayProposalOutcome(weightedOutcome),
    totalVotes,
    totalWeight,
    equalBallots,
    viewerBallot,
    viewerBallotLabel,
    standing,
    policy: displayPollPolicy(proposal.pollPolicy),
    cap: proposal.pollPolicy.totalWeightCap,
    canEditAnalysis,
    canMaintain,
    votingCanOpen,
    canConvert,
    decisionOpen,
    decisionNote,
    votingMembersNow,
    plan: publication ? taskPlanDisplay(publication) : null,
    publicationOptionLabel,
    publicationOptionKey: publication ? publication.optionKey : null,
    publicationBoxText:
      publication && publicationOptionLabel !== null
        ? publicationBoxText({ optionLabel: publicationOptionLabel, optionKey: publication.optionKey, publicationStatus: publication.status })
        : null,
    longTaskList,
    rules: {
      legacyNoRoster,
      voteOpenedAt: proposal.voteOpenedAt,
      snapshot,
      roster,
      eligibleRoleLabels,
    },
    channels: channels.map((channel) => ({ id: channel.id, name: channel.name })),
  };

  return (
    <ProposalDetailView
      display={display}
      actions={{ castBallot: castBallotAction, openVoting: openVotingAction, decide: decideAction, toTask: toTaskAction }}
    />
  );
}
