import { canConvertProposalDecision } from '../../../../../lib/proposal-task';
import { TaskPublicationPlan } from '../../../../../components/tanduna/TaskPublicationPlan';
import { publicationAllowsVoting } from '../../../../../lib/task-publication-web';
import { decideAction } from './decision-actions';
import { toTaskAction } from './task-actions';
import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { capabilitiesForProjectRole, isDomainError, type ProjectRole } from '@multiplayer/domain';
import { Icon } from '../../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../../../../components/tanduna/LocationBar';
import { PlainMarkdown } from '../../../../../components/tanduna/PlainMarkdown';
import { PollAdvisory } from '../../../../../components/tanduna/PollAdvisory';
import {
  PollOptionList,
  PollOutcomeSummary,
  optionLabel,
  type PollPhase,
} from '../../../../../components/tanduna/PollOptions';
import {
  PollWeighting,
  formatMoment,
  pollWeightTag,
  type PollStandingState,
} from '../../../../../components/tanduna/PollPolicy';
import { VotingPower } from '../../../../../components/tanduna/VotingPower';
import { SubmitButton } from '../../../../../components/tanduna/SubmitButton';
import { StatusTag, Tag } from '../../../../../components/tanduna/Tag';
import { humanize, plural, roleLabel } from '../../../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { POLICY_ROLES, isEqualWeightPolicy } from '../../../../../lib/poll-form';
import {
  hasLongProposalContent,
  proposalAnchors,
  proposalNextStep,
  publicationBoxText,
} from '../../../../../lib/proposal-presentation';
import { getScopedProposalView, loadProjectWorkspace } from '../../../../../lib/scoped';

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

/**
 * Poll detail: the decision point. Header (status, weighting, phase), then the
 * viewer's standing and the recorded decision with its maintainer actions, so
 * eligibility and the next step are read before the long content. The saved
 * body follows in full, then the frozen plan, options, running result and
 * recommendation on the left with the rules and discussion on the right. Every
 * mutation is a server action; the page never claims success before the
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
      ? { kind: 'can-vote', weight: currentViewerWeight, entry: viewerEntry, equalBallots }
      : !membership
        ? { kind: 'not-member' }
        : !hasVotingRole(membership.role)
          ? { kind: 'role-excluded', role: membership.role }
          : phase === 'before'
            ? { kind: 'eligible-when-opens', role: membership.role }
            : phase === 'open'
              ? { kind: 'not-in-roster', openedAt: proposal.voteOpenedAt }
              : { kind: 'closed' };
  const canVote = standing.kind === 'can-vote';

  const phaseLine =
    phase === 'before'
      ? 'In discussion'
      : phase === 'open'
        ? `Voting${proposal.voteOpenedAt !== null ? ` since ${formatMoment(proposal.voteOpenedAt)}` : ' open'} · ${plural(totalVotes, 'ballot')}`
        : `${humanize(status)} · ${plural(totalVotes, 'ballot')}`;

  const optionList = (
    <PollOptionList
      options={options}
      tallies={weightedTallies}
      outcome={weightedOutcome}
      totalWeight={totalWeight}
      phase={phase}
      equalBallots={equalBallots}
      recommendedKey={recommendedKey}
      viewerBallot={viewerBallot}
      choice={canVote ? { name: 'option' } : null}
    />
  );

  // Next step from saved status and the actual scoped publication only; approval alone never means published.
  const nextStep = proposalNextStep({ status, publicationStatus: publication?.status ?? null, slug: project.slug });
  const anchors = proposalAnchors({
    phase,
    long: hasLongProposalContent({ body: proposal.body, hasPublication: publication !== null }),
  });
  // Maintainer-only workspace links to the frozen tasks. A short list stays in the publication box as
  // before; a long one moves into a closed native disclosure after the action controls so the actions
  // are not pushed below dozens of links. Every link and title is kept either way.
  const maintainerTaskLinks = canMaintain && publication ? (
    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{publication.request.snapshot.tasks.map((task) => <li key={task.taskId}><Link className="td-link" href={`/p/${projectSlug}/tasks/${task.taskId}`}>{task.fields.title}</Link></li>)}</ol>
  ) : null;
  const longTaskList = publication !== null && publication.request.snapshot.tasks.length > LONG_TASK_LIST;

  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: 'Proposals', href: `/p/${project.slug}/proposals` },
          { label: proposal.title },
        ]}
        meta={<span>rev {proposal.revision}</span>}
        actions={
          <>
            {canEditAnalysis ? (
              <Link href={`${proposalPath(project.slug, proposal.id)}/analysis`} className="td-btn td-btn-sm">
                <Icon name="info" size={14} />
                Edit analysis
              </Link>
            ) : null}
            {proposal.advisory ? (
              <a href="#recommendation" className="td-btn td-btn-ghost td-btn-sm">
                <Icon name="sparkle" size={14} />
                Recommendation
              </a>
            ) : null}
          </>
        }
      />
      <main className="td-content td-content-wide">
        {notice === 'analysis-saved' ? (
          <p role="status" className="td-notice mb-4" data-tone="success">
            <b>Analysis saved.</b> Revision {proposal.revision}.
          </p>
        ) : notice === 'changed' ? (
          <p role="status" className="td-notice mb-4" data-tone="accent">
            <b>This proposal changed since you loaded it.</b> Your last action was not applied.
          </p>
        ) : notice === 'choose' ? (
          <p role="status" className="td-notice mb-4" data-tone="danger">
            <b>Choose an option</b> before casting your ballot.
          </p>
        ) : null}

        <ContentTitle
          title={proposal.title}
          sub={phaseLine}
          tags={
            <>
              <StatusTag kind="proposal" status={status} />
              <Tag tone={weightTag.tone}>{weightTag.text}</Tag>
              {proposal.advisory ? <Tag tone="info">Recommendation saved</Tag> : null}
            </>
          }
        />
        {anchors.length > 0 ? (
          <nav aria-label="On this page" className="td-tags mt-3">
            {anchors.map((anchor) => (
              <a key={anchor.href} href={anchor.href} className="td-btn td-btn-ghost td-btn-sm">
                {anchor.label}
              </a>
            ))}
          </nav>
        ) : null}

        {/* Standing and decision first: the same components and guards, moved above the long content. */}
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <section className="td-group !mt-0" aria-label="Your vote">
            <VotingPower
              standing={standing}
              phase={phase}
              policy={proposal.pollPolicy}
              slug={project.slug}
              viewerBallotLabel={viewerBallotLabel}
              equalBallots={equalBallots}
              legacyEqual={proposal.pollMode === 'LEGACY_EQUAL'}
              cap={proposal.pollPolicy.totalWeightCap}
            />
          </section>

          <section className="td-group !mt-0" aria-labelledby="decision-title">
            <div className="td-group-head">
              <h2 id="decision-title">Decision</h2>
            </div>
            <dl className="td-rules">
              <dt>Status</dt>
              <dd>
                <StatusTag kind="proposal" status={status} />
              </dd>
              <dt>Recorded</dt>
              <dd>{DECISION_LINE[status] ?? humanize(status)}</dd>
              {['DECIDED_APPROVED', 'IMPLEMENTING', 'DELIVERED'].includes(status) ? <>
                <dt>Approved alternative</dt>
                <dd>{approvedOption ? <><strong>{approvedOption.label}</strong> ({approvedOption.key})<PlainMarkdown source={approvedOption.explanation} /></> : 'Not recorded.'}</dd>
              </> : null}
              <dt>Next</dt>
              <dd>
                {nextStep.text}
                {nextStep.kind === 'published' ? <>{' '}<Link className="td-link" href={nextStep.href}>{nextStep.label}</Link></> : null}
              </dd>
            </dl>

            {canMaintain ? <p className="mt-3"><Link className="td-btn td-btn-sm" href={`/p/${projectSlug}/proposals/${proposalId}/tasks`}>{publication ? 'Open submitted task plan' : status === 'DISCUSSION' ? 'Prepare task plan and waves' : 'View saved task plan'}</Link></p> : null}
            {publication ? <div className="td-box mt-3">
              <p className="td-box-title">Linked task publication</p>
              <p className="td-box-text">{publicationBoxText({ optionLabel: optionLabel(options, publication.optionKey), optionKey: publication.optionKey, publicationStatus: publication.status })}</p>
              {longTaskList ? null : maintainerTaskLinks}
            </div> : null}
            {canMaintain && status === 'DISCUSSION' && publicationAllowsVoting(publication) ? (
              <form action={openVotingAction} className="td-box mt-3">
                <input type="hidden" name="slug" value={project.slug} />
                <input type="hidden" name="proposalId" value={proposal.id} />
                <p className="td-box-title">Open voting</p>
                <p className="td-box-text">
                  Freezes the roster at {plural(votingMembersNow, 'voter')} and their weights. Cannot be undone.
                </p>
                <div className="mt-3">
                  <SubmitButton pendingLabel="Opening voting…">Open voting</SubmitButton>
                </div>
              </form>
            ) : null}

            {canMaintain && status === 'VOTING' ? (
              <div className="td-box mt-3">
                <p className="td-box-title">Record the decision</p>
                <p className="td-box-text">Closes voting. The tally stays visible.</p>
                <div className="td-form-actions mt-3">
                  <form action={decideAction}>
                    <input type="hidden" name="slug" value={project.slug} />
                    <input type="hidden" name="proposalId" value={proposal.id} />
                    <input type="hidden" name="approved" value="yes" />
                    {publication ? <label className="mb-3 block text-sm">Reviewed option to approve
                      <select name="approvedOptionKey" required defaultValue="" className="td-input mt-2 w-full min-w-0">
                        <option value="">Choose the reviewed option</option>
                        <option value={publication.optionKey}>{optionLabel(options, publication.optionKey)} ({publication.optionKey})</option>
                      </select>
                    </label> : <label className="mb-3 block text-sm">Alternative to approve
                      <select name="approvedOptionKey" required defaultValue="" className="td-input mt-2 w-full min-w-0">
                        <option value="">Choose an alternative</option>
                        {options.map((option) => <option key={option.key} value={option.key}>{option.label} ({option.key})</option>)}
                      </select>
                    </label>}
                    <SubmitButton pendingLabel="Approving…">Approve</SubmitButton>
                  </form>
                  <form action={decideAction}>
                    <input type="hidden" name="slug" value={project.slug} />
                    <input type="hidden" name="proposalId" value={proposal.id} />
                    <input type="hidden" name="approved" value="no" />
                    <SubmitButton pendingLabel="Rejecting…" className="td-btn">
                      Reject
                    </SubmitButton>
                  </form>
                </div>
              </div>
            ) : null}

            {status === 'DECIDED_APPROVED' && !publication ? (
              <div className="td-box mt-3">
                <p className="td-box-title">Next</p>
                <p className="td-box-text">{canConvertProposalDecision(proposal, options)
                  ? 'Create a draft task from the recorded decision.'
                  : 'No approved alternative was recorded.'}</p>
                {canMaintain && canConvertProposalDecision(proposal, options) ? (
                  <form action={toTaskAction} className="mt-3">
                    <input type="hidden" name="proposalId" value={proposal.id} />
                    <input type="hidden" name="slug" value={projectSlug} />
                    <SubmitButton pendingLabel="Creating draft…">Create task draft from proposal</SubmitButton>
                  </form>
                ) : canMaintain ? <Link className="td-link mt-3 inline-block" href={`/p/${projectSlug}/tasks/new`}>Author a new task draft</Link> : null}
              </div>
            ) : null}

            {longTaskList && maintainerTaskLinks && publication ? (
              <details className="td-details mt-3">
                <summary>
                  Tasks <span className="td-details-note">{publication.request.snapshot.tasks.length}</span>
                </summary>
                {maintainerTaskLinks}
              </details>
            ) : null}
          </section>
        </div>

        {proposal.body.trim() ? (
          <div className="mt-6 max-w-[72ch]">
            <PlainMarkdown source={proposal.body} />
          </div>
        ) : null}

        <div className="td-split mt-6">
          <div>
            {publication ? <TaskPublicationPlan publication={publication} optionLabel={optionLabel(options, publication.optionKey)} /> : null}
            <Group id="poll-title" title={phase === 'open' ? 'Ballot' : 'Options'} count={plural(options.length, 'option')} flush anchorTarget>
              <div className="grid gap-3">
                {canVote ? (
                  <form action={castBallotAction}>
                    <input type="hidden" name="slug" value={project.slug} />
                    <input type="hidden" name="proposalId" value={proposal.id} />
                    <fieldset className="min-w-0 border-0 p-0">
                      <legend className="sr-only">Choose one option</legend>
                      {optionList}
                    </fieldset>
                    <div className="td-form-actions mt-3">
                      <SubmitButton pendingLabel={viewerBallot ? 'Replacing ballot…' : 'Casting ballot…'}>
                        {viewerBallot ? 'Replace ballot' : `Cast ballot · counts ${standing.kind === 'can-vote' ? standing.weight : 1}`}
                      </SubmitButton>
                      <p className="td-hint mt-0">Your latest ballot is the one that counts.</p>
                    </div>
                  </form>
                ) : (
                  optionList
                )}
                {phase !== 'before' ? (
                  <PollOutcomeSummary
                    outcome={weightedOutcome}
                    options={options}
                    totalVotes={totalVotes}
                    totalWeight={totalWeight}
                    phase={phase}
                    equalBallots={equalBallots}
                  />
                ) : null}
              </div>
            </Group>

            {proposal.advisory ? (
              <section className="td-group" id="recommendation" aria-labelledby="recommendation-title">
                <div className="td-group-head">
                  <h2 id="recommendation-title">Recommendation</h2>
                  <span className="td-group-count">Saved analysis</span>
                </div>
                <PollAdvisory
                  advisory={proposal.advisory}
                  recommendedLabel={optionLabel(options, proposal.advisory.recommendedOptionKey)}
                />
              </section>
            ) : null}
          </div>

          <aside aria-label="Rules and discussion">
            <Group id="weighting-title" title="How ballots count" flush>
              <PollWeighting
                policy={proposal.pollPolicy}
                phase={phase}
                legacyNoRoster={legacyNoRoster}
                voteOpenedAt={proposal.voteOpenedAt}
                snapshot={proposal.voteSnapshot}
                names={names}
                eligibleRoleLabels={eligibleRoleLabels}
                votingMembersNow={votingMembersNow}
              />
            </Group>

            <Group id="discuss-title" title="Discuss" count={channels.length} anchorTarget>
              {channels.length > 0 ? (
                <ul className="td-list">
                  {channels.map((channel) => (
                    <li key={channel.id} className="td-row !min-h-[36px]">
                      <Icon name="hash" className="shrink-0 text-[var(--text-muted)]" />
                      <div className="td-row-main">
                        <Link href={`/p/${project.slug}/channels/${channel.id}`} className="td-row-title !text-[13px]">
                          {channel.name}
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="td-more">No channels yet.</p>
              )}
            </Group>
          </aside>
        </div>
      </main>
    </>
  );
}
