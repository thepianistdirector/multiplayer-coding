import Link from 'next/link';
import type { ScopedProposalView } from '@multiplayer/server';
import { showcaseIntro } from '../../lib/campaign-discovery';
import { formatTokenRange, isEqualWeightPolicy, percentOf } from '../../lib/poll-form';
import type { MessageSummary, PullSummary, ReleaseSummary, TaskSummary } from '../../lib/scoped';
import { Mark } from '../Mark';
import { Avatar } from './Avatar';
import { BetaTag } from './Frame';
import { Icon } from './Icon';
import { Bar } from './LocationBar';
import { MessageTime, messageTimestamp } from './MessageTime';
import { MessageBody } from './MessageBody';
import { PollOptionList, PollOutcomeSummary, optionLabel, outcomeSentence, type PollPhase } from './PollOptions';
import { PolicyRulesTable, contributionRule, formatMoment, policyRules, pollWeightTag } from './PollPolicy';
import { projectGroups, type ChannelEntry } from './ProjectNav';
import { StatusDot, StatusTag, Tag } from './Tag';
import { humanize, isOpenTask, kindLabel, plural, visibilityLabel } from './labels';

/** Real, anonymously readable data behind the landing presentation. */
export type Presentation = {
  project: { slug: string; name: string; tagline: string; kind: string; visibility: string };
  channels: ChannelEntry[];
  memberCount: number;
  view: ScopedProposalView;
  thread: { channel: ChannelEntry; messages: MessageSummary[] } | null;
  tasks: TaskSummary[];
  pulls: PullSummary[];
  releases: ReleaseSummary[];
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

  const { project, channels, memberCount, view } = presentation;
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
            {channels.length > 0 ? (
              <div className="td-nav-group">
                <p className="td-nav-caption">
                  <span>Channels</span>
                </p>
                <div className="td-nav td-nav-sub">
                  {channels.slice(0, 4).map((channel) => (
                    <Link key={channel.id} href={`${workspaceHref}/channels/${channel.id}`} className="td-nav-link">
                      <Icon name="hash" />
                      <span className="td-nav-label">{channel.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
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

/** Conversation beside the poll, with the decision kept apart from the tally. Live data only. */
export function DiscussionScene({ presentation }: { presentation: Presentation }) {
  const { project, thread, view } = presentation;
  const { proposal, options } = view;
  const facts = pollFacts(view, project.slug);
  const channelHref = thread ? `/p/${project.slug}/channels/${thread.channel.id}` : `/p/${project.slug}`;
  const messages = thread ? thread.messages.slice(-4) : [];
  const result =
    facts.phase === 'before'
      ? 'Voting has not opened.'
      : outcomeSentence({
          outcome: view.weightedOutcome,
          options,
          totalWeight: view.totalWeight,
          phase: facts.phase,
          equalBallots: facts.equalBallots,
        });
  return (
    <div className="td-scene">
      <Bar
        preview
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          thread ? { label: `#${thread.channel.name}`, href: channelHref } : { label: 'Channels' },
        ]}
        actions={
          <Link href={facts.href} className="td-btn td-btn-sm">
            Open this poll
            <Icon name="arrow-right" size={14} />
          </Link>
        }
      />
      <div className="td-scene-body">
        <div className="td-scene-pane">
          <p className="td-scene-title">
            <Icon name="hash" size={14} />
            {thread ? thread.channel.name : 'Conversation'}
            {thread ? <span className="td-group-count">{plural(thread.messages.length, 'message')}</span> : null}
            {thread ? <Link href={channelHref}>Open channel</Link> : null}
          </p>
          {messages.length > 0 ? (
            <ol className="td-thread !pb-0">
              {messages.map((message) => {
                const at = messageTimestamp(message);
                return (
                  <li key={message.id} className="td-msg">
                    <Avatar name={message.authorDisplayName} />
                    <div className="min-w-0">
                      <div className="td-msg-head">
                        <span className="td-msg-author">{message.authorDisplayName}</span>
                        {message.authorType !== 'HUMAN' ? <Tag tone="muted">{humanize(message.authorType)}</Tag> : null}
                        {at !== null ? <MessageTime at={at} /> : null}
                      </div>
                      <p className="td-msg-body"><MessageBody body={message.body} mentions={message.mentions} /></p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="td-more">No messages yet.</p>
          )}
        </div>
        <div className="td-scene-pane">
          <p className="td-scene-title">
            <Icon name="vote" size={14} />
            Poll
            <Link href={facts.href}>Open</Link>
          </p>
          <p className="m-0 text-[14px] font-medium text-[var(--text-primary)]">{proposal.title}</p>
          <p className="td-more !mt-1">{facts.phaseLine}</p>
          <dl className="td-props mt-3">
            <dt>Status</dt>
            <dd>
              <StatusTag kind="proposal" status={proposal.status} />
            </dd>
            <dt>Result</dt>
            <dd className="!items-start !py-1.5 leading-snug">{result}</dd>
            <dt>Decision</dt>
            <dd className="!items-start !py-1.5 leading-snug">{DECISION_LINE[proposal.status] ?? humanize(proposal.status)}</dd>
            {proposal.voteOpenedAt !== null ? (
              <>
                <dt>Roster</dt>
                <dd>{plural(proposal.voteSnapshot.length, 'eligible member')}, frozen at opening</dd>
              </>
            ) : null}
          </dl>
        </div>
      </div>
    </div>
  );
}

/** Tasks beside review: what the project is building and what came back. Live data only. */
export function WorkScene({ presentation }: { presentation: Presentation }) {
  const { project, tasks, pulls, releases } = presentation;
  const openTasks = tasks.filter((task) => isOpenTask(task.status)).slice(0, 5);
  const shownPulls = [...pulls].sort((a, b) => b.number - a.number).slice(0, 3);
  const shownReleases = releases.slice(0, 2);
  const tasksHref = `/p/${project.slug}/tasks`;
  return (
    <div className="td-scene">
      <Bar
        preview
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Quests', href: tasksHref }]}
        actions={
          <Link href={tasksHref} className="td-btn td-btn-sm">
            All quests
            <Icon name="arrow-right" size={14} />
          </Link>
        }
      />
      <div className="td-scene-body">
        <div className="td-scene-pane">
          <p className="td-scene-title">
            <Icon name="check" size={14} />
            Quests
            <span className="td-group-count">{openTasks.length} open</span>
          </p>
          {openTasks.length > 0 ? (
            <ul className="td-list">
              {openTasks.map((task) => (
                <li key={task.id} className="td-row">
                  <StatusDot kind="task" status={task.status} />
                  <div className="td-row-main">
                    <Link href={`/p/${project.slug}/tasks/${task.id}`} className="td-row-title">
                      {task.title}
                    </Link>
                    {task.acceptanceCriteria.length > 0 ? (
                      <p className="td-row-sub">
                        {plural(task.acceptanceCriteria.length, 'acceptance criterion', 'acceptance criteria')}
                      </p>
                    ) : null}
                  </div>
                  <div className="td-row-meta">
                    <StatusTag kind="task" status={task.status} />
                    <span>rev {task.revision}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="td-more">No open quests right now.</p>
          )}
        </div>
        <div className="td-scene-pane">
          <p className="td-scene-title">
            <Icon name="pull" size={14} />
            Review
            <Link href={`/p/${project.slug}/pulls`}>All pull requests</Link>
          </p>
          {shownPulls.length > 0 ? (
            <ul className="td-list">
              {shownPulls.map((pull) => (
                <li key={pull.id} className="td-row">
                  <Icon name="pull" className="shrink-0 text-[var(--text-muted)]" />
                  <div className="td-row-main">
                    {pull.htmlUrl ? (
                      <a href={pull.htmlUrl} className="td-row-title" rel="noopener noreferrer">
                        #{pull.number} {pull.title}
                      </a>
                    ) : (
                      <span className="td-row-title">
                        #{pull.number} {pull.title}
                      </span>
                    )}
                  </div>
                  <div className="td-row-meta">
                    <Tag tone={pull.draft ? 'accent' : 'info'}>{pull.draft ? 'Draft' : 'Ready'}</Tag>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="td-more">No pull requests linked yet.</p>
          )}
          <p className="td-scene-title mt-4">
            <Icon name="tag" size={14} />
            Releases
            <Link href={`/p/${project.slug}/releases`}>All releases</Link>
          </p>
          {shownReleases.length > 0 ? (
            <ul className="td-list">
              {shownReleases.map((release) => (
                <li key={release.id} className="td-row">
                  <Icon name="tag" className="shrink-0 text-[var(--text-muted)]" />
                  <div className="td-row-main">
                    <Link href={`/projects/${project.slug}/releases/${release.id}`} className="td-row-title">
                      {release.title}
                    </Link>
                    {release.body ? <p className="td-row-sub">{release.body}</p> : null}
                  </div>
                  <div className="td-row-meta">
                    <span className="font-mono">{release.tag}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="td-more">No releases yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
