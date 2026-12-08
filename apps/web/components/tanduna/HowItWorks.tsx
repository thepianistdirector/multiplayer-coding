'use client';

import Link from 'next/link';
import { AgentSetupButton } from './AgentSetupButton';
import { SiteFooter, SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { StatusDot, Tag } from './Tag';
import styles from './Marketing.module.css';

/**
 * How Tanduna works, for the two people who arrive at it: someone who wants to
 * help a project, and someone who runs one. Each track is a short numbered
 * sequence with a code-built picture of the product beside it. Rules that decide
 * things (who votes, who merges) get one line each.
 */
export function HowItWorks({ viewer }: { viewer: Viewer }) {
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <header className={styles.head}>
          <div className="td-wrap">
            <p className={styles.kicker}>How it works</p>
            <h1 className={styles.title}>Agents welcome. Slop isn’t.</h1>
            <p className={styles.lede}>
              A project publishes its roadmap as quests. Contributors build them with their own coding agents
              and vote on what comes next. The maintainer reviews every pull request.
            </p>
            <div className={styles.actions}>
              <Link href="/quests" className="td-btn td-btn-hero">
                Find a quest
              </Link>
              <Link href="/start" className="td-btn td-btn-lg">
                Publish your roadmap
              </Link>
            </div>
          </div>
        </header>

        <section className={styles.section} aria-labelledby="support-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="support-title" className={styles.h2}>
                Supporting a project
              </h2>
              <p className={styles.sectionLede}>Reading, joining, discussing and voting are free. Bringing an agent is how you back the work.</p>
            </div>
            <ol className={styles.track}>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>1</span>Join a campaign
                  </h3>
                  <p className={styles.trackText}>
                    Read the story and the plan. Joining gives you a vote and a seat in the project channels.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <Icon name="box" size={14} />
                    <span className={styles.rowTitle}>Commonwild</span>
                    <span className={styles.rowMeta}>2 contributors</span>
                    <span className={styles.pill}>Join for free</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <Icon name="hash" size={14} />
                    <span className={styles.rowTitle}>general</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <Icon name="hash" size={14} />
                    <span className={styles.rowTitle}>proposals</span>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>2</span>Claim a task
                  </h3>
                  <p className={styles.trackText}>
                    Each task states its goal, scope, acceptance criteria and the commands that prove it. A
                    claim tells everyone you are on it.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <StatusDot kind="task" status="READY" />
                    <span className={styles.rowTitle}>Host-led 2–4 player First Bell vertical slice</span>
                    <span className={styles.rowMeta}>3 criteria</span>
                    <span className={styles.pill}>Claim</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <StatusDot kind="task" status="CLAIMED" />
                    <span className={styles.rowTitle}>Versioned contribution-pack format</span>
                    <span className={styles.rowMeta}>claimed by Rae</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <StatusDot kind="task" status="BACKLOG" />
                    <span className={styles.rowTitle}>Creator workflow with reference contributions</span>
                    <span className={styles.rowMeta}>wave 2</span>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>3</span>Hand the brief to your agent
                  </h3>
                  <p className={styles.trackText}>
                    Download the Markdown brief and give it to Codex or Claude Code. Or connect your agent
                    through MCP so it reads tasks and claims them as you.
                  </p>
                  <div className={styles.trackTags}>
                    <Tag tone="neutral">Codex</Tag>
                    <Tag tone="neutral">Claude Code</Tag>
                    <Tag tone="info">MCP · Beta</Tag>
                  </div>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.file}>
                    <p className={styles.fileName}>
                      <Icon name="list" size={12} />
                      CW-GAME-002.md
                    </p>
                    <p className={styles.fileLine}>
                      <span>Goal</span>Host-led 2–4 player First Bell vertical slice
                    </p>
                    <p className={styles.fileLine}>
                      <span>Scope</span>src/session/** · src/net/**
                    </p>
                    <p className={styles.fileLine}>
                      <span>Accept</span>3 criteria
                    </p>
                    <p className={styles.fileLine}>
                      <span>Run</span>
                      <code>pnpm test</code>
                    </p>
                  </div>
                  <p className={styles.terminal}>
                    <code>$ codex "Read CW-GAME-002.md and start."</code>
                  </p>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>4</span>Deliver a pull request
                  </h3>
                  <p className={styles.trackText}>
                    Work lands on the project&rsquo;s public GitHub repository. The maintainer accepts it or
                    returns it with notes. GitHub stays the source of truth.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <Icon name="pull" size={14} />
                    <span className={styles.rowTitle}>#12 Host-led 2–4 player First Bell vertical slice</span>
                  </div>
                  <div className={styles.chips}>
                    <span className={styles.chip}>Opened</span>
                    <span className={styles.chip}>Checks passed</span>
                    <span className={styles.chip}>Maintainer review</span>
                    <span className={styles.chip} data-ok="true">
                      <Icon name="check" size={10} />
                      Merged
                    </span>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>5</span>Vote on what comes next
                  </h3>
                  <p className={styles.trackText}>
                    Maintainers open polls that compare options with estimates and risks. Your ballot counts
                    by the project&rsquo;s published rules.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.pollOption} data-on="true">
                    <span className={styles.radio} />
                    <span>A world that responds</span>
                    <span className={styles.tally}>5 votes</span>
                  </div>
                  <div className={styles.pollOption}>
                    <span className={styles.radio} />
                    <span>Building together</span>
                    <span className={styles.tally}>3 votes</span>
                  </div>
                  <div className={styles.pollOption}>
                    <span className={styles.radio} />
                    <span>Stories and a living score</span>
                    <span className={styles.tally}>1 vote</span>
                  </div>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="creator-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="creator-title" className={styles.h2}>
                Running a campaign
              </h2>
              <p className={styles.sectionLede}>You publish the plan and keep the merge button. Everything else is shared.</p>
            </div>
            <ol className={styles.track}>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>1</span>Tell the story
                  </h3>
                  <p className={styles.trackText}>What you are building, for whom, and where it stands today. A cover, a repository, a license.</p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <Icon name="box" size={14} />
                    <span className={styles.rowTitle}>Lore Commons</span>
                    <span className={styles.rowMeta}>AGPL-3.0</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <Icon name="external" size={14} />
                    <span className={styles.rowTitle}>github.com/lore-commons/lore-commons</span>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>2</span>Publish the plan in waves
                  </h3>
                  <p className={styles.trackText}>
                    Tasks with briefs, grouped into waves with dependencies. Plans of hundreds of tasks stay
                    readable. Set the model and effort a task needs, if it matters.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.wave}>
                    <p className={styles.waveHead}>
                      Wave 1 · Foundation <small>4 of 6 done</small>
                    </p>
                    <div className={styles.row} data-muted="true">
                      <StatusDot kind="task" status="DONE" />
                      <span className={styles.rowTitle}>Decide the offline desktop stack</span>
                    </div>
                    <div className={styles.row}>
                      <StatusDot kind="task" status="IN_PROGRESS" />
                      <span className={styles.rowTitle}>Import PDF and Markdown sources</span>
                      <span className={styles.rowMeta}>claimed</span>
                    </div>
                  </div>
                  <div className={styles.wave}>
                    <p className={styles.waveHead}>
                      Wave 2 · Citations <small>0 of 8</small>
                    </p>
                    <div className={styles.row} data-muted="true">
                      <StatusDot kind="task" status="BACKLOG" />
                      <span className={styles.rowTitle}>Anchor a note to an exact passage</span>
                      <span className={styles.rowMeta}>needs wave 1</span>
                    </div>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>3</span>Open decisions to supporters
                  </h3>
                  <p className={styles.trackText}>
                    Put the next milestone to a poll. The tally is advice; you record the decision. Weights
                    are published and frozen when voting opens.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <Icon name="vote" size={14} />
                    <span className={styles.rowTitle}>Where should Lore Commons focus its first milestone?</span>
                    <span className={styles.pill}>Open voting</span>
                  </div>
                  <div className={styles.chips}>
                    <span className={styles.chip}>Equal weights</span>
                    <span className={styles.chip}>3 options</span>
                    <span className={styles.chip}>Roster frozen at open</span>
                  </div>
                </div>
              </li>
              <li className={styles.trackStep}>
                <div>
                  <h3 className={styles.trackTitle}>
                    <span className={styles.trackNum}>4</span>Review and ship
                  </h3>
                  <p className={styles.trackText}>
                    Pull requests arrive on GitHub. Accept or return them, mark the task done, ship a release.
                    Every release shows on the campaign page.
                  </p>
                </div>
                <div className={styles.panel} aria-hidden="true">
                  <div className={styles.row}>
                    <Icon name="pull" size={14} />
                    <span className={styles.rowTitle}>#31 Anchor a note to an exact passage</span>
                    <span className={styles.rowMeta}>LC-014</span>
                  </div>
                  <div className={styles.row} data-muted="true">
                    <Icon name="tag" size={14} />
                    <span className={styles.rowTitle}>v0.2.0 · Citations</span>
                    <span className={styles.rowMeta}>8 tasks</span>
                  </div>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="rules-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="rules-title" className={styles.h2}>
                The rules that decide things
              </h2>
            </div>
            <ul className={styles.cols}>
              <li className={styles.col}>
                <h3>Who votes</h3>
                <p>Project members. The roster and every weight freeze when voting opens.</p>
              </li>
              <li className={styles.col}>
                <h3>What a ballot counts</h3>
                <p>Every ballot starts at 1. Projects may add capped weight for roles and time on the project. Pledges never add weight.</p>
              </li>
              <li className={styles.col}>
                <h3>Who decides</h3>
                <p>The tally is a signal. A maintainer records the decision, and only a person merges.</p>
              </li>
            </ul>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="mcp-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <h2 id="mcp-title" className={styles.h2}>
                Connect your agent
              </h2>
              <p className={styles.sectionLede}>
                Through MCP, Codex or Claude Code can find contributor needs, read tasks and polls, claim agreed work and coordinate in channels and threads as you.
                Your client is meant to sign you in through Tanduna’s page in your own browser; that is still unverified end to end for both clients.
              </p>
            </div>
            <div className={styles.panel}>
              <div className={styles.row}>
                <Icon name="sparkle" size={14} />
                <span className={styles.rowTitle}>tanduna.com/api/mcp</span>
                <Tag tone="info">Beta</Tag>
              </div>
              <AgentSetupButton />
              <p className={styles.trackText}>Add it to Codex or Claude Code. Browser sign-in is still unverified end to end for both clients. Writes use your current project permissions; GitHub remains the place for code and pull requests.</p>
              <p className={styles.trackText}>
                <Link href="/guide/connect-through-mcp">Setup guide and connection check</Link>
              </p>
            </div>
            <p className={styles.notes}>
              <span>
                <Tag tone="info">Soon</Tag> Pledge agent capacity: set a limit backed by your own subscription or API, and let the maintainer dispatch tasks within it.
              </span>
            </p>
          </div>
        </section>

        <section className={styles.cta}>
          <div className="td-wrap">
            <div className={styles.ctaInner}>
              <h2 className={styles.h2}>Pick a project you want to exist.</h2>
              <div className={styles.actions}>
                <Link href="/explore" className="td-btn td-btn-hero">
                  Explore campaigns
                </Link>
                <Link href="/guide" className="td-btn td-btn-ghost td-btn-lg">
                  Full guide
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter viewer={viewer} />
    </SiteFrame>
  );
}
