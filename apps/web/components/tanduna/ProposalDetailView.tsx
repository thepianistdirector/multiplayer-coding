'use client';

/*
 * This file is a client boundary on purpose. Do not remove the directive.
 *
 * The whole synchronous presentation of the proposal page (location bar, main,
 * ballot, decision disclosure, frozen plan, recommendation, rules, discussion)
 * renders from plain props inside this one module, the same mitigation the
 * frozen plan view established. The props are the display projection built by
 * `lib/proposal-detail-display.ts` on the server; server actions arrive as typed
 * references and are bound to the same forms, hidden fields and labels as
 * before. This module accepts no ReactNode subtree from the server.
 */
import Link from 'next/link';
import type { ProposalDetailActions, ProposalDetailDisplay } from '../../lib/proposal-detail-display';
import { Icon } from './Icon';
import { Bar, ContentTitle, Group } from './LocationBar';
import { PlainMarkdown } from './PlainMarkdown';
import { PollAdvisory } from './PollAdvisory';
import { PollOptionList, PollOutcomeSummary } from './PollOptions';
import { PollWeighting } from './PollPolicy';
import { SubmitButton } from './SubmitButton';
import { StatusTag, Tag } from './Tag';
import { TaskPublicationPlanView } from './TaskPublicationPlanView';
import { VotingPower } from './VotingPower';
import { plural } from './labels';

export function ProposalDetailView({ display, actions }: { display: ProposalDetailDisplay; actions: ProposalDetailActions }) {
  const {
    project,
    proposal,
    notice,
    phase,
    phaseLine,
    weightTag,
    advisory,
    recommendedLabel,
    recommendedKey,
    recorded,
    decisionLine,
    showApproved,
    approvedOption,
    next,
    anchors,
    options,
    tallies,
    outcome,
    totalVotes,
    totalWeight,
    equalBallots,
    viewerBallot,
    viewerBallotLabel,
    standing,
    policy,
    cap,
    canEditAnalysis,
    canMaintain,
    votingCanOpen,
    canConvert,
    decisionOpen,
    decisionNote,
    votingMembersNow,
    plan,
    publicationOptionLabel,
    publicationOptionKey,
    publicationBoxText,
    longTaskList,
    rules,
    channels,
  } = display;
  const status = proposal.status;
  const projectSlug = project.slug;
  const proposalId = proposal.id;
  const canVote = standing.kind === 'can-vote';
  // Names only for roster rows, from the server-built roster; the rows are already in print order.
  const names = new Map(
    rules.roster.rows.flatMap((row) => (row.name === null ? [] : [[row.userId, row.name] as const])),
  );
  const planTasks = plan?.request.snapshot.tasks ?? [];
  const nextLine = (
    <>
      {next.text}
      {next.href !== null && next.label !== null ? <>{' '}<Link className="td-link" href={next.href}>{next.label}</Link></> : null}
    </>
  );
  // Maintainer-only workspace links to the frozen tasks. A short list stays in the publication box as
  // before; a long one moves into a closed native disclosure after the action controls so the actions
  // are not pushed below dozens of links. Every link and title is kept either way.
  const maintainerTaskLinks = canMaintain && plan ? (
    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{planTasks.map((task) => <li key={task.taskId}><Link className="td-link" href={`/p/${projectSlug}/tasks/${task.taskId}`}>{task.fields.title}</Link></li>)}</ol>
  ) : null;

  const optionList = (
    <PollOptionList
      options={options}
      tallies={tallies}
      outcome={outcome}
      totalWeight={totalWeight}
      phase={phase}
      equalBallots={equalBallots}
      recommendedKey={recommendedKey}
      viewerBallot={viewerBallot}
      choice={canVote ? { name: 'option' } : null}
    />
  );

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
          canEditAnalysis ? (
            <Link href={`/p/${project.slug}/proposals/${proposal.id}/analysis`} className="td-btn td-btn-sm">
              <Icon name="info" size={14} />
              Edit analysis
            </Link>
          ) : null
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
              {advisory ? (
                <a href="#recommendation-title" className="td-tag-link">
                  <Tag tone="info">Recommendation</Tag>
                </a>
              ) : null}
            </>
          }
        />

        {/* A recorded outcome is stated before anything else; open polls show no placeholder here. */}
        {recorded ? (
          <section className="td-box mt-4" aria-labelledby="outcome-title">
            <p className="td-box-title" id="outcome-title">Outcome</p>
            <dl className="td-rules mt-2">
              <dt>Recorded</dt>
              <dd>{decisionLine}</dd>
              {showApproved ? <>
                <dt>Approved</dt>
                <dd>{approvedOption ? <><strong>{approvedOption.label}</strong> ({approvedOption.key})<PlainMarkdown source={approvedOption.explanation} /></> : 'Not recorded.'}</dd>
              </> : null}
              <dt>Next</dt>
              <dd>{nextLine}</dd>
            </dl>
          </section>
        ) : null}

        {anchors.length > 0 ? (
          <nav aria-label="On this page" className="td-tags mt-3">
            {anchors.map((anchor) => (
              <a key={anchor.href} href={anchor.href} className="td-btn td-btn-ghost td-btn-sm">
                {anchor.label}
              </a>
            ))}
          </nav>
        ) : null}

        {/* The full saved body comes before the ballot: read the proposal, then vote. */}
        {proposal.body.trim() ? (
          <div className="mt-6 max-w-[72ch]">
            <PlainMarkdown source={proposal.body} />
          </div>
        ) : null}

        <div className="td-split mt-6">
          <div>
            <Group id="poll-title" title={phase === 'open' ? 'Ballot' : 'Options'} count={plural(options.length, 'option')} flush anchorTarget>
              <div className="grid gap-3">
                <VotingPower
                  standing={standing}
                  phase={phase}
                  policy={policy}
                  slug={project.slug}
                  viewerBallotLabel={viewerBallotLabel}
                  equalBallots={equalBallots}
                  legacyEqual={proposal.legacyEqual}
                  cap={cap}
                />
                {canVote ? (
                  <form action={actions.castBallot}>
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
                    outcome={outcome}
                    options={options}
                    totalVotes={totalVotes}
                    totalWeight={totalWeight}
                    phase={phase}
                    equalBallots={equalBallots}
                  />
                ) : null}
              </div>
            </Group>

            {/* Maintainer acts, after the ballot. Recording a decision is a separate act from voting. */}
            {canMaintain ? (
              <details className="td-details mt-6" open={decisionOpen || undefined}>
                <summary>
                  Decision
                  {decisionNote ? <span className="td-details-note">{decisionNote}</span> : null}
                </summary>
                <div className="td-details-body grid gap-3">
                  {recorded ? null : (
                    <dl className="td-rules">
                      <dt>Status</dt>
                      <dd>
                        <StatusTag kind="proposal" status={status} />
                      </dd>
                      <dt>Next</dt>
                      <dd>{nextLine}</dd>
                    </dl>
                  )}

                  <p className="m-0"><Link className="td-btn td-btn-sm" href={`/p/${projectSlug}/proposals/${proposalId}/tasks`}>{plan ? 'Open submitted quest plan' : status === 'DISCUSSION' ? 'Prepare quest plan and waves' : 'View saved quest plan'}</Link></p>
                  {plan && publicationBoxText !== null ? <div className="td-box">
                    <p className="td-box-title">Linked quest publication</p>
                    <p className="td-box-text">{publicationBoxText}</p>
                    {longTaskList ? null : maintainerTaskLinks}
                  </div> : null}
                  {votingCanOpen ? (
                    <form action={actions.openVoting} className="td-box">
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

                  {status === 'VOTING' ? (
                    <div className="td-box">
                      <p className="td-box-title">Record the decision</p>
                      <p className="td-box-text">Closes voting. The tally stays visible.</p>
                      <div className="td-form-actions mt-3">
                        <form action={actions.decide}>
                          <input type="hidden" name="slug" value={project.slug} />
                          <input type="hidden" name="proposalId" value={proposal.id} />
                          <input type="hidden" name="approved" value="yes" />
                          {plan && publicationOptionKey !== null && publicationOptionLabel !== null ? <label className="mb-3 block text-sm">Reviewed option to approve
                            <select name="approvedOptionKey" required defaultValue="" className="td-input mt-2 w-full min-w-0">
                              <option value="">Choose the reviewed option</option>
                              <option value={publicationOptionKey}>{publicationOptionLabel} ({publicationOptionKey})</option>
                            </select>
                          </label> : <label className="mb-3 block text-sm">Alternative to approve
                            <select name="approvedOptionKey" required defaultValue="" className="td-input mt-2 w-full min-w-0">
                              <option value="">Choose an alternative</option>
                              {options.map((option) => <option key={option.key} value={option.key}>{option.label} ({option.key})</option>)}
                            </select>
                          </label>}
                          <SubmitButton pendingLabel="Approving…">Approve</SubmitButton>
                        </form>
                        <form action={actions.decide}>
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

                  {status === 'DECIDED_APPROVED' && !plan ? (
                    <div className="td-box">
                      <p className="td-box-title">Quest draft</p>
                      <p className="td-box-text">{canConvert
                        ? 'Create a draft quest from the recorded decision.'
                        : 'No approved alternative was recorded.'}</p>
                      {canConvert ? (
                        <form action={actions.toTask} className="mt-3">
                          <input type="hidden" name="proposalId" value={proposal.id} />
                          <input type="hidden" name="slug" value={projectSlug} />
                          <SubmitButton pendingLabel="Creating draft…">Create quest draft from proposal</SubmitButton>
                        </form>
                      ) : <Link className="td-link mt-3 inline-block" href={`/p/${projectSlug}/tasks/new`}>Author a new quest draft</Link>}
                    </div>
                  ) : null}

                  {longTaskList && maintainerTaskLinks && plan ? (
                    <details className="td-details">
                      <summary>
                        Quests <span className="td-details-note">{planTasks.length}</span>
                      </summary>
                      {maintainerTaskLinks}
                    </details>
                  ) : null}
                </div>
              </details>
            ) : null}

            {/* The frozen plan is part of the decision record; it follows the ballot so it never buries it. */}
            {plan && publicationOptionLabel !== null ? (
              <section id="plan-title" tabIndex={-1} className="mt-6 scroll-mt-36 outline-none md:scroll-mt-20" aria-label="Quest plan">
                <TaskPublicationPlanView plan={plan} optionLabel={publicationOptionLabel} />
              </section>
            ) : null}

            {advisory && recommendedLabel !== null ? (
              <section className="td-group" id="recommendation" aria-labelledby="recommendation-title">
                <div className="td-group-head">
                  <h2 id="recommendation-title" tabIndex={-1} className="scroll-mt-36 md:scroll-mt-20">Recommendation</h2>
                  <span className="td-group-count">Saved analysis</span>
                </div>
                <PollAdvisory
                  advisory={advisory}
                  recommendedLabel={recommendedLabel}
                />
              </section>
            ) : null}
          </div>

          <aside aria-label="Rules and discussion">
            <Group id="weighting-title" title="Rules" flush>
              <PollWeighting
                policy={policy}
                phase={phase}
                legacyNoRoster={rules.legacyNoRoster}
                voteOpenedAt={rules.voteOpenedAt}
                snapshot={rules.snapshot}
                names={names}
                eligibleRoleLabels={rules.eligibleRoleLabels}
                votingMembersNow={votingMembersNow}
                roster={rules.roster}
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
