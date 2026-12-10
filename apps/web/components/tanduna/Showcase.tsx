import Link from 'next/link';
import type { ScopedProposalView } from '@multiplayer/server';
import { showcaseIntro } from '../../lib/campaign-discovery';
import { formatTokenRange, isEqualWeightPolicy, percentOf } from '../../lib/poll-form';
import { Mark } from '../Mark';
import { BetaTag } from './Frame';
import { Icon } from './Icon';
import { Bar } from './LocationBar';
import { PollOptionList, PollOutcomeSummary, optionLabel, type PollPhase } from './PollOptions';
import { PolicyRulesTable, contributionRule, formatMoment, policyRules, pollWeightTag } from './PollPolicy';
import { projectGroups } from './ProjectNav';
import { StatusTag, Tag } from './Tag';
import { humanize, kindLabel, plural, visibilityLabel } from './labels';

/** Real, anonymously readable data behind the landing presentation. */
export type Presentation = {
  project: { slug: string; name: string; tagline: string; kind: string; visibility: string };
  memberCount: number;
  view: ScopedProposalView;
};

const DECISION_LINE: Record<string, string> = {
  DISCUSSION: 'None yet.',
  VOTING: 'None yet.',
  DECIDED_APPROVED: 'Approved by a maintainer.',
  DECIDED_REJECTED: 'Rejected by a maintainer.',
  DEFERRED: 'Deferred.',
  IMPLEMENTING: 'Approved. Work under way.',
  DELIVERED: 'Approved and delivered.',
};

function pollPhase(status: string): PollPhase {
  return status === 'DRAFT' || status === 'DISCUSSION' ? 'before' : status === 'VOTING' ? 'open' : 'closed';
}

function pollFacts(view: ScopedProposalView, slug: string) {
  const { proposal } = view;
  const phase = pollPhase(proposal.status);
  const legacyNoRoster = proposal.pollMode === 'LEGACY_EQUAL' && proposal.voteOpenedAt === null && phase !== 'before';
  const equalPolicy = isEqualWeightPolicy(proposal.pollPolicy);
  const equalBallots = legacyNoRoster || equalPolicy;
  const phaseLine =
    phase === 'before'
      ? 'In discussion'
      : phase === 'open'
        ? `Voting${proposal.voteOpenedAt !== null ? ` since ${formatMoment(proposal.voteOpenedAt)}` : ' open'} · ${plural(view.totalVotes, 'ballot')}`
        : `${humanize(proposal.status)} · ${plural(view.totalVotes, 'ballot')} counted`;
  return {
    phase,
    legacyNoRoster,
    equalPolicy,
    equalBallots,
    phaseLine,
    weightTag: pollWeightTag({ legacyNoRoster, equal: equalPolicy }),
    href: `/p/${slug}/proposals/${proposal.id}`,
  };
}

/** One sentence naming the rule this poll actually applies, for the small-screen preview. */
function ruleSentence(view: ScopedProposalView, facts: ReturnType<typeof pollFacts>): string {
  if (facts.legacyNoRoster) return 'Every ballot counts 1.';
  const rules = policyRules(view.proposal.pollPolicy);
  const additions = rules
    .filter((rule) => (rule.label === 'Roles' || rule.label === 'Time on project') && rule.value !== 'No addition')
    .map((rule) => `${rule.label.toLowerCase()} ${rule.value}`);
  const contribution = contributionRule(view.proposal.pollPolicy);
  const head = facts.equalPolicy
    ? 'Equal weights: every ballot counts 1.'
    : `Weighted: every ballot starts at 1, plus ${additions.join(' and ')}.`;
  const tail = contribution.active ? ' Accepted work adds weight.' : '';
  return head + tail;
}

/**
 * The product, presented as the product: a real project's real poll inside the
 * same sidebar, location bar and content panel the workspace uses. Every control
 * is a real link to an existing page; nothing is decorative.
 *
 * At and above 900px the full composition renders with the sidebar. Below, a
 * simplified, complete presentation of the same poll: location links, title,
 * phase, the first options with their key facts, the rule this poll applies, a
 * link to the full poll and links to the project's sections. Nothing is cropped,
 * so nothing focusable is ever hidden.
 */
export function Showcase({
  presentation,
  caption,
}: {
  presentation: Presentation | null;
  /** Caption under the frame. The default names the saved poll; a caller states the project's own status. */
  caption?: string | undefined;
}) {
  if (!presentation) {
    return (
      <div className="td-showcase">
        <div className="td-showcase-frame">
          <div className="td-demo">
            <div className="td-panel">
              <Bar preview crumbs={[{ label: 'Explore', href: '/explore' }, { label: 'Public projects' }]} />
              <div className="td-content">
                <div className="td-empty">
                  <p className="td-empty-title">No public poll to show yet.</p>
                  <p>When a public project saves a poll, it appears here.</p>
                  <div className="td-empty-actions">
                    <Link href="/explore" className="td-btn td-btn-sm">
                      Explore projects
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { project, memberCount, view } = presentation;
  const { proposal, options } = view;
  const status = proposal.status;
  const intro = showcaseIntro(proposal.body);
  const facts = pollFacts(view, project.slug);
  const recommendedKey = proposal.advisory?.recommendedOptionKey ?? null;
  const showTallies = facts.phase !== 'before';
  const workspaceHref = `/p/${project.slug}`;
  const proposalsHref = `${workspaceHref}/proposals`;
  const tasksHref = `${workspaceHref}/tasks`;
  const tags = (
    <div className="td-tags mb-2">
      <StatusTag kind="proposal" status={status} />
      <Tag tone={facts.weightTag.tone}>{facts.weightTag.text}</Tag>
      {proposal.advisory ? <Tag tone="info">Recommendation saved</Tag> : null}
    </div>
  );
  const miniOptions = options.slice(0, 3);

  return (
    <section className="td-showcase" aria-label="Product preview">
      <div className="td-showcase-frame">
        <div className="td-demo">
          <nav className="td-sidebar" aria-label="Preview navigation">
            <div className="td-sidebar-head">
              <span className="td-ws">
                <Mark size={18} />
                <span>Tanduna</span>
                <BetaTag />
              </span>
              <Link href="/explore" className="td-iconbtn" aria-label="Explore projects" title="Explore projects">
                <Icon name="search" />
              </Link>
              <Link
                href={`${proposalsHref}/new`}
                className="td-iconbtn td-iconbtn-raised"
                aria-label="New proposal"
                title="New proposal"
              >
                <Icon name="compose" />
              </Link>
            </div>
            <div className="td-nav">
              <Link href="/explore" className="td-nav-link">
                <Icon name="compass" />
                <span className="td-nav-label">Explore</span>
              </Link>
            </div>
            <div className="td-nav-group">
              <div className="td-side-project">
                <p className="td-side-project-name">
                  <Icon name="box" size={14} />
                  <span>{project.name}</span>
                </p>
                <p className="td-side-project-meta">
                  {visibilityLabel(project.visibility)} · {kindLabel(project.kind)} ·{' '}
                  <Link href={`/projects/${project.slug}`}>Public page</Link>
                </p>
              </div>
              <div className="td-nav td-nav-sub">
                {projectGroups(project.slug).map((group, index) => (
                  <div key={group.label ?? index} className="td-nav">
                    {group.label ? <p className="td-nav-caption td-nav-caption-sub">{group.label}</p> : null}
                    {group.items.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="td-nav-link"
                        data-active={item.label === 'Proposals' ? 'true' : undefined}
                      >
                        <Icon name={item.icon} />
                        <span className="td-nav-label">{item.label}</span>
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </nav>
          <div className="td-panel">
            <div className="td-demo-full">
              <Bar
                preview
                crumbs={[
                  { label: project.name, href: workspaceHref },
                  { label: 'Proposals', href: proposalsHref },
                  { label: proposal.title },
                ]}
                meta={<span>{plural(memberCount, 'member')}</span>}
                actions={
                  <Link href={facts.href} className="td-btn td-btn-sm">
                    Open this poll
                    <Icon name="arrow-right" size={14} />
                  </Link>
                }
              />
              <div className="td-content">
                {tags}
                <h3 className="td-title">
                  <Link href={facts.href} className="no-underline text-inherit">
                    {proposal.title}
                  </Link>
                </h3>
                <p className="td-sub">{facts.phaseLine}</p>
                {intro ? <p className="td-sub mt-2 max-w-[70ch]">{intro}</p> : null}
                <div className="td-split mt-5">
                  <div>
                    <div className="td-group-head !mt-0">
                      <h4 className="m-0 text-[13px] font-medium">Poll</h4>
                      <span className="td-group-count">{plural(options.length, 'option')}</span>
                    </div>
                    <PollOptionList
                      options={options}
                      tallies={view.weightedTallies}
                      outcome={view.weightedOutcome}
                      totalWeight={view.totalWeight}
                      phase={facts.phase}
                      equalBallots={facts.equalBallots}
                      recommendedKey={recommendedKey}
                      viewerBallot={null}
                      choice={null}
                      recommendationHref={`${facts.href}#recommendation`}
                    />
                    {facts.phase !== 'before' ? (
                      <PollOutcomeSummary
                        outcome={view.weightedOutcome}
                        options={options}
                        totalVotes={view.totalVotes}
                        totalWeight={view.totalWeight}
                        phase={facts.phase}
                        equalBallots={facts.equalBallots}
                      />
                    ) : null}
                  </div>
                  <div>
                    <div className="td-group-head !mt-0">
                      <h4 className="m-0 text-[13px] font-medium">Decision</h4>
                    </div>
                    <dl className="td-rules">
                      <dt>Status</dt>
                      <dd>
                        <StatusTag kind="proposal" status={status} />
                      </dd>
                      <dt>Decision</dt>
                      <dd>{DECISION_LINE[status] ?? humanize(status)}</dd>
                      {proposal.voteOpenedAt !== null ? (
                        <>
                          <dt>Roster</dt>
                          <dd>{plural(proposal.voteSnapshot.length, 'eligible member')}, frozen at opening</dd>
                        </>
                      ) : null}
                      {proposal.advisory ? (
                        <>
                          <dt>Recommends</dt>
                          <dd>
                            {optionLabel(options, proposal.advisory.recommendedOptionKey)} · {proposal.advisory.source}
                          </dd>
                        </>
                      ) : null}
                    </dl>
                    <div className="td-group-head mt-5">
                      <h4 className="m-0 text-[13px] font-medium">How ballots count</h4>
                      <Link href={`${facts.href}#weighting-title`}>Full rules</Link>
                    </div>
                    {facts.legacyNoRoster ? (
                      <p className="td-more !mt-0">Every ballot counts 1.</p>
                    ) : (
                      <>
                        <PolicyRulesTable policy={proposal.pollPolicy} compact />
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="td-demo-mini td-mini">
              <Bar
                preview
                crumbs={[
                  { label: project.name, href: workspaceHref },
                  { label: 'Proposals', href: proposalsHref },
                  { label: proposal.title },
                ]}
              />
              <div className="td-content">
                {tags}
                <h3 className="td-title">
                  <Link href={facts.href} className="no-underline text-inherit">
                    {proposal.title}
                  </Link>
                </h3>
                <p className="td-sub">{facts.phaseLine}</p>
                <ul className="td-mini-options" aria-label="Options">
                  {miniOptions.map((option) => {
                    const tally = view.weightedTallies.find((item) => item.optionKey === option.key);
                    const ballots = tally?.ballots ?? 0;
                    const weight = tally?.weight ?? 0;
                    const leads =
                      view.weightedOutcome.kind !== 'NO_VOTES' && view.weightedOutcome.optionKeys.includes(option.key);
                    return (
                      <li key={option.id} className="td-mini-option">
                        <div className="td-option-head">
                          <span className="td-option-title">{option.label}</span>
                          {recommendedKey === option.key ? <Tag tone="info">Recommended</Tag> : null}
                          {leads ? (
                            view.weightedOutcome.kind === 'WINNER' ? (
                              <Tag tone="success">{facts.phase === 'open' ? 'Leading' : 'Most weight'}</Tag>
                            ) : (
                              <Tag tone="warning">Tied</Tag>
                            )
                          ) : null}
                        </div>
                        {option.explanation.trim() ? (
                          <p className="td-option-text td-clamp-2">{option.explanation}</p>
                        ) : null}
                        {option.estimatedTokens ? (
                          <p className="td-mini-fact">
                            Estimated <b>{formatTokenRange(option.estimatedTokens.min, option.estimatedTokens.max)}</b>
                            {option.risks.length > 0 ? ` · ${plural(option.risks.length, 'risk')}` : ''}
                          </p>
                        ) : option.risks.length > 0 ? (
                          <p className="td-mini-fact">{plural(option.risks.length, 'risk')} recorded</p>
                        ) : null}
                        {showTallies ? (
                          <p className="td-mini-fact">
                            <b>{facts.equalBallots ? plural(ballots, 'ballot') : `${weight} weight`}</b>
                            {view.totalWeight > 0 ? ` · ${percentOf(weight, view.totalWeight)}%` : ''}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {options.length > miniOptions.length ? (
                  <p className="td-more">
                    {plural(options.length - miniOptions.length, 'more option')} with estimates and risks on the full
                    page.
                  </p>
                ) : null}
                <p className="td-mini-fact mt-3">
                  <b>How ballots count.</b> {ruleSentence(view, facts)}
                </p>
              </div>
              <div className="td-mini-foot">
                <Link href={facts.href} className="td-btn td-btn-primary td-btn-lg w-full">
                  Open the full poll
                  <Icon name="arrow-right" size={14} />
                </Link>
                <nav aria-label="Project sections, preview" className="td-mini-nav">
                  <Link href={workspaceHref} className="td-nav-link">
                    <Icon name="circle-dot" />
                    <span className="td-nav-label">Overview</span>
                  </Link>
                  <Link href={proposalsHref} className="td-nav-link" data-active="true">
                    <Icon name="vote" />
                    <span className="td-nav-label">Proposals</span>
                  </Link>
                  <Link href={tasksHref} className="td-nav-link">
                    <Icon name="check" />
                    <span className="td-nav-label">Quests</span>
                  </Link>
                </nav>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="td-showcase-caption">
        {caption ?? `A poll from ${project.name}. Every control opens the real page.`}
      </p>
    </section>
  );
}
