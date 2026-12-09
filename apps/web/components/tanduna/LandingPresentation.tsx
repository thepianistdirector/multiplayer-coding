'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AgentSetupButton } from './AgentSetupButton';
import { ProjectScene, projectArt } from './DiscoveryCampaigns';
import { DiscoveryProjectCover } from './DiscoveryProjectCover';
import { SiteFrame, type Viewer } from './Frame';
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { PlanMeter } from './PlanMeter';
import { InlineMarkdown } from './PlainMarkdown';
import { Showcase, type Presentation } from './Showcase';
import { Tag } from './Tag';
import { plural } from './labels';
import type { LandingCampaign, LandingState } from '../../lib/landing-campaigns';
import type { ProjectMedia } from '../../lib/project-media-form';
import styles from './Landing.module.css';

/** The saved cover for a campaign (its first saved image), or null when it has none. */
function savedCover(campaign: LandingCampaign): ProjectMedia | null {
  return campaign.cover ?? null;
}

const REPOSITORY_URL = 'https://github.com/thepianistdirector/multiplayer-coding';

/**
 * The public landing (Ticket & Stamp, rethink 2026-12-06): a cobalt hero with a
 * stamped quest ticket, the Gauntlet at the door, the route every contribution
 * takes (each station opens to a short explanation), what contributors and
 * maintainers get, the projects, how members steer, the inference-only ways to
 * back a project, and the door for maintainers. Every figure comes from saved
 * rows; every link comes from the project it sits in. Illustrations are marked
 * "Example"; stations and backer forms that are not live carry "Soon".
 */
export function LandingPresentation({
  viewer,
  campaigns,
  state,
  presentation,
  totals,
  unavailable = false,
}: {
  viewer: Viewer;
  campaigns: LandingCampaign[];
  state: LandingState;
  presentation: Presentation | null;
  /** Site-wide public counts, not only the featured projects. */
  totals: { projects: number; quests: string | null };
  /** Live project data could not be read; say so instead of showing an empty site. */
  unavailable?: boolean;
}) {
  const [lead, ...rest] = campaigns;
  const liveQuest = lead?.nextTasks[0] ?? null;
  return (
    <SiteFrame viewer={viewer}>
      <main className={styles.page}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={`td-wrap ${styles.heroInner}`}>
            <div className={styles.heroCopy}>
              <p className={styles.kicker}>
                <span className={styles.kickerDot} aria-hidden="true" />
                Public beta · Season 0
              </p>
              <h1 id="hero-title" className={styles.heroTitle}>
                AI slop is killing open source. We built the bouncer.
              </h1>
              <div className={styles.heroSide}>
                <p className={styles.heroLede}>
                  Projects publish quests from their roadmap. Your agent builds them on your machine. The maintainer reviews your contribution.
                </p>
                <div className={styles.actions}>
                  <Link href="/quests" className={`${styles.btn} ${styles.btnLight}`}>
                    Find a quest
                    <Icon name="arrow-right" size={14} />
                  </Link>
                  <Link href="/start" className={`${styles.btn} ${styles.btnOutlineLight}`}>
                    Publish your roadmap
                  </Link>
                </div>
              </div>
            </div>
            <HeroTicket />
            {lead && liveQuest ? (
              <p className={styles.liveQuest}>
                <span className={styles.liveLabel}>{state === 'example' ? 'Example quest' : 'Featured quest'}</span>
                <Link href={liveQuest.href} className={styles.liveLink}>
                  {liveQuest.title}
                </Link>
                <span className={styles.liveProject}>in {lead.name}</span>
              </p>
            ) : null}
            <ul className={styles.promises} aria-label="What Tanduna promises">
              <li>
                <b>Free</b>
                <span>for open source. Joining, following and voting too.</span>
              </li>
              <li>
                <b>Your login</b>
                <span>Your agent runs on your machine. Tanduna never sees your AI credentials.</span>
              </li>
              <li>
                <b>5 checks</b>
                <span>on every quest pull request, before a maintainer spends a minute on it.</span>
              </li>
            </ul>
            {totals.projects > 0 ? (
              <p className={styles.heroFacts}>
                <span>{plural(totals.projects, 'public project')}</span>
                {totals.quests ? <span>{totals.quests}</span> : null}
              </p>
            ) : null}
          </div>
        </section>

        <GauntletDoor />

        <section className={styles.route} aria-labelledby="route-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <p className={styles.eyebrow}>The route</p>
              <h2 id="route-title" className={styles.h2}>
                From roadmap to merged work
              </h2>
              <p className={styles.sectionLede}>Seven stations, one way in. Open any of them.</p>
            </div>
            <ol className={styles.stations}>
              {ROUTE.map((station, index) => (
                <li key={station.name} className={styles.station} data-gate={station.gate ? 'true' : undefined}>
                  <details className={styles.stationDetails} name="route" open={station.gate ? true : undefined}>
                    <summary className={styles.stationSummary}>
                      <span className={styles.stationDot} aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className={styles.stationName}>{station.name}</span>
                      <span className={styles.stationLine}>{station.line}</span>
                      {station.live ? null : <Tag tone="info">Soon</Tag>}
                      <span className={styles.stationToggle} aria-hidden="true" />
                    </summary>
                    <p className={styles.stationMore}>{station.more}</p>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <AudienceSwitch />

        <section className={styles.projects} aria-labelledby="projects-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <p className={styles.eyebrow}>Projects</p>
              <h2 id="projects-title" className={styles.h2}>
                {unavailable ? 'Projects are offline for a moment' : lead ? (state === 'example' ? 'What a project looks like' : 'Roadmaps getting ready') : totals.projects > 0 ? 'Roadmaps on Tanduna' : 'The first roadmaps are on their way'}
              </h2>
              {lead && state === 'example' ? <p className={styles.sectionLede}>Example projects, so you can see the shape of a campaign before real ones open.</p> : null}
            </div>
            {unavailable ? <OfflineProjects /> : lead ? <FeaturedCampaign campaign={lead} /> : <EmptyProjects signedIn={viewer !== null} first={totals.projects === 0} />}
            {rest.length > 0 ? (
              <>
                <div className={styles.gridHead}>
                  <h3 id="campaigns-title" className={styles.h3}>
                    {state === 'example' ? 'More examples' : 'More projects'}
                  </h3>
                  <Link href="/explore" className={styles.textLink}>
                    All projects
                    <Icon name="arrow-right" size={12} />
                  </Link>
                </div>
                <ul className={styles.cards}>
                  {rest.map((campaign) => (
                    <CampaignCard key={campaign.slug} campaign={campaign} />
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </section>

        <section className={styles.steer} aria-labelledby="steer-title">
          <div className={`td-wrap ${presentation ? styles.stack : styles.split}`}>
            <div className={styles.splitCopy}>
              <p className={styles.eyebrow}>Steering</p>
              <h2 id="steer-title" className={styles.h2}>
                The roadmap decides. Not the loudest PR.
              </h2>
              <p className={styles.sectionLede}>Members vote on options. A maintainer records the decision.</p>
              <ul className={styles.checks}>
                <li>Every poll says who can vote and what each vote weighs.</li>
                <li>The voter roster freezes when voting opens.</li>
                <li>A vote is advice until the maintainer records the decision.</li>
              </ul>
            </div>
            {presentation ? (
              <div className={styles.showcase}>
                <Showcase presentation={presentation} caption={`A poll from ${presentation.project.name}. Every control opens the real page.`} />
              </div>
            ) : (
              <ExampleBallot />
            )}
          </div>
        </section>

        <section id="how" className={styles.fuel} aria-labelledby="how-title">
          <div className="td-wrap">
            <div className={styles.sectionHead}>
              <p className={styles.eyebrow}>Backers</p>
              <h2 id="how-title" className={styles.h2}>
                Back a project with inference.
              </h2>
              <p className={styles.sectionLede}>Your machine, your login, their roadmap. Fuel is counted in tokens, and it only runs on quests a maintainer accepted.</p>
            </div>
            <ul className={styles.fuelGrid}>
              <li className={styles.fuelCard} data-live="true">
                <p className={styles.fuelKicker}>
                  <span className={styles.fuelMark}>Your agent</span>
                  <Tag tone="success">Live</Tag>
                </p>
                <h3 className={styles.h3}>Run a quest locally</h3>
                <p className={styles.cardText}>Connect Codex or Claude Code to find contributor needs and read quest briefs. Delivery is a pull request on GitHub.</p>
                <pre className={styles.miniTerm} aria-label="Example command">
                  <code>$ codex &quot;Read task-brief.md and start.&quot;</code>
                </pre>
                <div className={styles.fuelActions}>
                  <AgentSetupButton />
                  <Link href="/guide/connect-through-mcp" className={styles.textLink}>
                    Connect Codex or Claude Code
                    <Icon name="arrow-right" size={12} />
                  </Link>
                </div>
              </li>
              <li className={styles.fuelCard}>
                <p className={styles.fuelKicker}>
                  <span className={styles.fuelMark}>Fuel line</span>
                  <Tag tone="info">Soon</Tag>
                </p>
                <h3 className={styles.h3}>Lend a capped key</h3>
                <p className={styles.cardText}>Set a token cap. It only runs quests a maintainer accepted. Revoke any time.</p>
              </li>
              <li className={styles.fuelCard}>
                <p className={styles.fuelKicker}>
                  <span className={styles.fuelMark}>Partner credits</span>
                  <Tag tone="info">Soon</Tag>
                </p>
                <h3 className={styles.h3}>Spend sponsored inference</h3>
                <p className={styles.cardText}>Labeled credits from dev-tool partners, for quests you choose. Autopilot follows later.</p>
              </li>
            </ul>
            <p className={styles.bandFoot}>
              <Link href="/how-it-works" className={styles.textLink}>
                How it works, in detail
                <Icon name="arrow-right" size={12} />
              </Link>
            </p>
          </div>
        </section>

        <section className={styles.record} aria-labelledby="record-title">
          <div className={`td-wrap ${styles.split}`}>
            <div className={styles.splitCopy}>
              <p className={styles.eyebrow}>
                Record
              </p>
              <h2 id="record-title" className={styles.h2}>
                A record you can’t fake.
              </h2>
              <p className={styles.sectionLede}>Merged quest pull requests that pass the Gauntlet appear on your profile while the project is public and the quest is published. Every stamp links to its pull request.</p>
            </div>
            <figure className={styles.passportFigure}>
              <div className={styles.passport} aria-hidden="true">
                <PassportStamp label="MERGED · QUEST · MERGED · QUEST ·" mark="×1" tone="cobalt" />
                <PassportStamp label="GAUNTLET · PASSED · GAUNTLET · PASSED ·" mark="5/5" tone="stamp" />
                <PassportStamp label="RECORDED · PUBLIC · PROFILE ·" mark="@" tone="ink" />
              </div>
              <figcaption className={styles.exampleNote}>Example passport</figcaption>
            </figure>
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="creators-title">
          <div className={`td-wrap ${styles.closingInner}`}>
            <div>
              <h2 id="creators-title" className={styles.closingTitle}>
                Your roadmap. Their agents. Your call.
              </h2>
              <p className={styles.closingLede}>Publish quests with acceptance criteria. Review only what fits.</p>
            </div>
            <div className={styles.actions}>
              <Link href="/start" className={`${styles.btn} ${styles.btnLight}`}>
                Publish your roadmap
              </Link>
              <Link href="/pricing" className={`${styles.btn} ${styles.btnOutlineLight}`}>
                Pricing
              </Link>
            </div>
            <p className={styles.openSource}>
              Tanduna is open source under the MIT license.{' '}
              <a href={REPOSITORY_URL} rel="noopener noreferrer">
                Read the code on GitHub
              </a>
            </p>
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}

/** The quest ticket of the hero: an example, stamped the way a quest is stamped on its route. */
function HeroTicket() {
  return (
    <figure className={styles.heroTicket}>
      <div className={styles.ticket}>
        <div className={styles.ticketBody}>
          <p className={styles.ticketNo}>
            <span>Example quest</span>
            <span className={styles.ticketMilestone}>Milestone · First export</span>
          </p>
          <p className={styles.ticketTitle}>Export the timeline to WebM with mixed audio</p>
          <ul className={styles.criteria} aria-label="Acceptance criteria">
            <li>Exports a 30-second 1080p project to a playable WebM</li>
            <li>Mixes audio tracks at their timeline gain</li>
            <li>Progress and cancel work during export</li>
          </ul>
          <p className={styles.ticketRules}>
            <span>fence src/export/** · tests/export/**</span>
            <span>size ≤ 400 lines</span>
          </p>
        </div>
        <div className={styles.ticketStub}>
          <div>
            <p className={styles.stubBig}>M</p>
            <p className={styles.stubSmall}>2–4 agent-hours</p>
          </div>
          <p className={styles.stubClaim}>
            <span>Claim</span>
            <b>1 of 1 held</b>
          </p>
        </div>
      </div>
      <div className={styles.stamps} aria-hidden="true">
        <span className={`${styles.stamp} ${styles.stampCobalt} ${styles.s1}`}>Spec accepted</span>
        <span className={`${styles.stamp} ${styles.s2}`}>Gauntlet 5/5</span>
        <span className={`${styles.stamp} ${styles.s3}`}>Merged</span>
      </div>
      <figcaption className={styles.srOnly}>An example quest ticket, stamped Spec accepted, Gauntlet 5 of 5 and Merged.</figcaption>
    </figure>
  );
}

/** The five checks the Gauntlet runs, worded as they appear in its GitHub check. */
const GATES = ['Quest link', 'Claim', 'Fence', 'Size', 'CI'] as const;

/** Example pull requests at the door. Labeled as examples; the reasons are the kinds the Gauntlet reports. */
const DOOR_EXAMPLES: { pr: string; title: string; failed: (typeof GATES)[number][]; reason: string }[] = [
  { pr: '#215', title: 'Refactor the timeline store', failed: ['Claim', 'Fence'], reason: 'Opened without the claim, and edits src/timeline/** outside the fence.' },
  { pr: '#219', title: 'Add every export format at once', failed: ['CI'], reason: 'The export tests fail. It is also over its 400-line budget, so the reviewer reads its size justification.' },
  { pr: '#221', title: 'Export the timeline to WebM', failed: [], reason: 'Inside the fence, 312 lines, CI green. A maintainer reviews it next.' },
];

/** The Gauntlet as the door: what it checks, and three example verdicts. */
function GauntletDoor() {
  return (
    <section className={styles.door} aria-labelledby="door-title">
      <div className={`td-wrap ${styles.split}`}>
        <div className={styles.splitCopy}>
          <p className={styles.eyebrow}>The Gauntlet</p>
          <h2 id="door-title" className={styles.h2}>
            Slop bounces at the door.
          </h2>
          <p className={styles.sectionLede}>
            Every pull request that names a quest goes through five checks. Break the quest’s rules and it bounces with the reason. Pass, and a maintainer reviews it.
          </p>
          <ul className={styles.gateList} aria-label="The five checks">
            {GATES.map((gate) => (
              <li key={gate}>{gate}</li>
            ))}
          </ul>
          <p className={styles.note}>
            It checks the quest’s rules, not the solution. It never runs your code and never merges. Verdicts post on GitHub as the “Tanduna Gauntlet” check.
          </p>
        </div>
        <ul className={styles.verdicts} aria-label="Example verdicts">
          {DOOR_EXAMPLES.map((example) => {
            const passed = example.failed.length === 0;
            return (
              <li key={example.pr} className={styles.verdict} data-passed={passed ? 'true' : 'false'}>
                <p className={styles.verdictHead}>
                  <span className={styles.verdictPr}>{example.pr}</span>
                  <span className={styles.verdictTitle}>{example.title}</span>
                </p>
                <p className={styles.chips}>
                  {GATES.map((gate) => (
                    <span key={gate} className={styles.chip} data-fail={example.failed.includes(gate) ? 'true' : undefined}>
                      <span aria-hidden="true">{example.failed.includes(gate) ? '✕' : '✓'}</span>
                      {gate}
                      <span className={styles.srOnly}>{example.failed.includes(gate) ? ' failed' : ' passed'}</span>
                    </span>
                  ))}
                </p>
                <p className={styles.verdictReason}>{example.reason}</p>
                <span className={`${styles.stamp} ${styles.verdictStamp} ${passed ? styles.stampCobalt : ''}`}>{passed ? 'To review' : 'Bounced'}</span>
              </li>
            );
          })}
          <li className={styles.exampleNote}>Example verdicts</li>
        </ul>
      </div>
    </section>
  );
}

/** A labeled example poll, shown while no public project has a poll to present. */
function ExampleBallot() {
  return (
    <figure className={styles.ballot}>
      <div className={styles.ballotHead}>
        <Tag tone="muted">Example poll</Tag>
        <span className={styles.ballotPhase}>Voting</span>
      </div>
      <p className={styles.ballotTitle}>Which export ships first?</p>
      <ul className={styles.ballotOptions}>
        <li>
          <span className={styles.radio} aria-hidden="true" />
          WebM with mixed audio
        </li>
        <li>
          <span className={styles.radio} aria-hidden="true" />
          Animated GIF
        </li>
        <li>
          <span className={styles.radio} aria-hidden="true" />
          Image sequence
        </li>
      </ul>
      <dl className={styles.ballotRules}>
        <div>
          <dt>Who votes</dt>
          <dd>Members on the roster frozen when voting opened</dd>
        </div>
        <div>
          <dt>Weight</dt>
          <dd>Equal, or by role and tenure, printed on the poll</dd>
        </div>
        <div>
          <dt>Decision</dt>
          <dd>Recorded by the maintainer, with the reason</dd>
        </div>
      </dl>
      <figcaption className={styles.note}>Illustration. Real polls appear here once a public project opens one.</figcaption>
    </figure>
  );
}

/** A round passport stamp, drawn in SVG; decorative. */
function PassportStamp({ label, mark, tone }: { label: string; mark: string; tone: 'cobalt' | 'stamp' | 'ink' }) {
  const id = `passport-${tone}`;
  return (
    <svg viewBox="0 0 120 120" className={styles.passportStamp} data-tone={tone}>
      <defs>
        <path id={id} d="M60 60 m-42 0 a42 42 0 1 1 84 0 a42 42 0 1 1 -84 0" />
      </defs>
      <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" strokeWidth="4" />
      <circle cx="60" cy="60" r="31" fill="currentColor" />
      <text fontSize="11" fontWeight="800" fill="currentColor">
        <textPath href={`#${id}`} textLength="259" lengthAdjust="spacing">
          {label}
        </textPath>
      </text>
      <text x="60" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="#fff">
        {mark}
      </text>
    </svg>
  );
}

/** The projects section while no public project is featured: an empty ticket that invites the first (or next) roadmap. */
/** Shown when live project data cannot be read: no counts, no invented projects. */
function OfflineProjects() {
  return (
    <div className={styles.emptyTicket} role="status">
      <div className={styles.emptyBody}>
        <p className={styles.ticketNo}>
          <span>Offline</span>
        </p>
        <p className={styles.emptyTitle}>Live projects are not loading right now.</p>
        <p className={styles.cardText}>Quests and project pages come back as soon as our database answers again.</p>
        <div className={styles.actions}>
          <Link href="/how-it-works" className={`${styles.btn} ${styles.btnInk}`}>
            How it works
          </Link>
          <Link href="/guide" className={`${styles.btn} ${styles.btnOutline}`}>
            Read the guide
          </Link>
        </div>
      </div>
      <div className={styles.emptyStub} aria-hidden="true">
        <span className={`${styles.stamp} ${styles.stampCobalt}`}>Delayed</span>
      </div>
    </div>
  );
}

function EmptyProjects({ signedIn, first }: { signedIn: boolean; first: boolean }) {
  return (
    <div className={styles.emptyTicket}>
      <div className={styles.emptyBody}>
        <p className={styles.ticketNo}>
          <span>{first ? 'Seat 001' : 'Open seat'}</span>
        </p>
        <p className={styles.emptyTitle}>{first ? 'This spot is for the first public roadmap.' : 'Your roadmap could be next.'}</p>
        <p className={styles.cardText}>Connect a public GitHub repository you own, write a few quests, and contributors’ agents can start on them.</p>
        <div className={styles.actions}>
          <Link href={signedIn ? '/app/projects/new' : '/start'} className={`${styles.btn} ${styles.btnInk}`}>
            {signedIn ? 'New project' : 'Publish your roadmap'}
          </Link>
          <Link href="/explore" className={`${styles.btn} ${styles.btnOutline}`}>
            Explore projects
          </Link>
        </div>
      </div>
      <div className={styles.emptyStub} aria-hidden="true">
        <span className={`${styles.stamp} ${styles.stampCobalt}`}>Open</span>
      </div>
    </div>
  );
}

/*
 * Rendered widths of a reference cover on the landing, derived from
 * Landing.module.css and the shared `.td-wrap` container: content =
 * min(1344px, 100vw) − 64px (−40px below 768px). The lead and every card have a
 * 1px border each side, so the picture is 2px narrower than its box.
 *
 * Lead: above 900px the grid is minmax(0, 7fr) minmax(360px, 5fr); the 360px
 * minimum binds below 930px, where the cover is (content − 2px) − 360px, and
 * above that it is 7/12 of (content − 2px). The cover also loses a 1px right
 * border there. Below 900px it spans the full content width.
 * Cards: 3 columns with 16px gaps from 1024px, 2 from 640px, 1 below.
 * Constants round so a width is never understated.
 */
const LEAD_COVER_SIZES =
  '(min-width: 1344px) 744.5px, (min-width: 930px) calc(58.334vw - 39.5px), (min-width: 900px) calc(100vw - 427px), (min-width: 768px) calc(100vw - 66px), calc(100vw - 42px)';
const CARD_COVER_SIZES =
  '(min-width: 1344px) 414px, (min-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), (min-width: 640px) calc(50vw - 30px), calc(100vw - 42px)';

/**
 * The cover for a campaign: the saved cover when the maintainers chose one, else
 * the reference picture when one exists, else the decorative scene. A saved cover
 * that cannot be served falls back to that same earlier art with a short status,
 * through DiscoveryProjectCover's existing failure and pre-hydration handling.
 */
function Cover({ campaign, priority = false, sizes }: { campaign: LandingCampaign; priority?: boolean; sizes: string }) {
  const cover = generatedCover(campaign.slug);
  const art = cover ? (
    <GeneratedCover cover={cover} priority={priority} sizes={sizes} />
  ) : (
    <ProjectScene {...projectArt({ slug: campaign.slug, name: campaign.name, category: campaign.category, tagline: campaign.tagline })} />
  );
  const media = savedCover(campaign);
  // Keyed by media id so a cover that failed earlier is tried afresh when a different one arrives.
  if (media) return <DiscoveryProjectCover key={media.id} media={media} priority={priority} showCaption fallback={art} />;
  return art;
}

/**
 * The cover link is decorative when it only repeats the generated or scene art,
 * and it is never a tab stop; the title link is the keyboard route. When the
 * maintainers chose a cover, its alt text, caption, reference label and any
 * unavailable status are their words, so the link stays in the reading order
 * for assistive technology while still not being a tab stop.
 */
function coverLinkA11y(media: ProjectMedia | null): { 'aria-hidden'?: 'true'; tabIndex: -1 } {
  return media ? { tabIndex: -1 } : { 'aria-hidden': 'true', tabIndex: -1 };
}

/**
 * The route every contribution takes. `live` says whether the product does this today;
 * `more` is what the station opens to (three sentences at most).
 */
const ROUTE: { name: string; line: string; more: string; live: boolean; gate?: boolean }[] = [
  {
    name: 'Roadmap',
    line: 'The maintainer sets the plan',
    more: 'Maintainers publish what they want built, in their order. Members vote on open options and the maintainer records the decision.',
    live: true,
  },
  {
    name: 'Quest',
    line: 'Goal, criteria, proof',
    more: 'Each quest states the goal, the acceptance criteria and how to prove it works. It also sets the fence: the files a change may touch.',
    live: true,
  },
  {
    name: 'Claim',
    line: 'One active claim per quest',
    more: 'You claim a quest before you build it. Only one person can hold the claim, and everyone can see who is working on it.',
    live: true,
  },
  {
    name: 'Run',
    line: 'Your agent, your machine',
    more: 'Codex or Claude Code builds it on your computer with your own login. Your agent reads the quest through Tanduna, which never sees your AI credentials.',
    live: true,
  },
  {
    name: 'Gauntlet',
    line: 'Where slop dies',
    more: 'Every pull request that names a quest is checked automatically: opened by whoever claimed it, inside the fence, under the size limit, and passing the CI checks the repository reports. The verdict and its reason show on GitHub and on Tanduna before a maintainer spends time on it.',
    live: true,
    gate: true,
  },
  {
    name: 'Review',
    line: 'A human says yes',
    more: 'A maintainer reads the change and decides on GitHub. Tanduna never merges anything.',
    live: true,
  },
  {
    name: 'Record',
    line: 'Merged work you can’t fake',
    more: 'Merged quest pull requests that pass the Gauntlet appear on your public profile, checked against GitHub.',
    live: true,
  },
];

/** Who Tanduna is for. Contributors first; every line describes something the product does today. */
const AUDIENCES = [
  {
    id: 'contributors',
    tab: 'I want to contribute',
    title: 'Help open source with work that gets merged.',
    points: [
      'Pick real work: quests come from the project’s own roadmap, with clear acceptance criteria.',
      'Build with the agent you already use, on your machine, with your own login.',
      'Claim a quest so other contributors can see you’re working on it.',
      'The Gauntlet tells you what to fix on your quest pull request before a maintainer looks.',
      'Joining, following and voting are free.',
    ],
    cta: { href: '/quests', label: 'Find a quest' },
  },
  {
    id: 'maintainers',
    tab: 'I maintain a project',
    title: 'Get help on your roadmap, not random pull requests.',
    points: [
      'Turn your roadmap into quests with criteria and a fence.',
      'The Gauntlet checks every pull request that names a quest and posts the reason when one breaks the quest’s rules.',
      'Members vote on open options; you record the decision.',
      'Contributors bring their own agents and inference.',
    ],
    cta: { href: '/start', label: 'Publish your roadmap' },
  },
] as const;

/** Two tabs that show what Tanduna gives contributors and maintainers, each with a picture of its day. */
function AudienceSwitch() {
  const [active, setActive] = useState<(typeof AUDIENCES)[number]['id']>('contributors');
  return (
    <section className={styles.audience} aria-labelledby="audience-title">
      <div className="td-wrap">
        <div className={styles.audienceHead}>
          <h2 id="audience-title" className={styles.h2}>
            What you get on Tanduna
          </h2>
          <div role="tablist" aria-labelledby="audience-title" className={styles.audienceTabs}>
            {AUDIENCES.map((audience) => (
              <button
                key={audience.id}
                type="button"
                role="tab"
                id={`audience-tab-${audience.id}`}
                aria-selected={active === audience.id}
                aria-controls={`audience-panel-${audience.id}`}
                tabIndex={active === audience.id ? 0 : -1}
                className={styles.audienceTab}
                onClick={() => setActive(audience.id)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
                  event.preventDefault();
                  const next = AUDIENCES.find((other) => other.id !== audience.id);
                  if (!next) return;
                  setActive(next.id);
                  document.getElementById(`audience-tab-${next.id}`)?.focus();
                }}
              >
                {audience.tab}
              </button>
            ))}
          </div>
        </div>
        {AUDIENCES.map((audience) => (
          <div
            key={audience.id}
            role="tabpanel"
            id={`audience-panel-${audience.id}`}
            aria-labelledby={`audience-tab-${audience.id}`}
            hidden={active !== audience.id}
            className={styles.audiencePanel}
          >
            <div className={styles.audienceCopy}>
              <h3 className={styles.audienceTitle}>{audience.title}</h3>
              <ul className={styles.checks}>
                {audience.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              <Link href={audience.cta.href} className={`${styles.btn} ${styles.btnCobalt}`}>
                {audience.cta.label}
                <Icon name="arrow-right" size={14} />
              </Link>
            </div>
            {audience.id === 'contributors' ? <ContributorSession /> : <MaintainerQueue />}
          </div>
        ))}
      </div>
    </section>
  );
}

/** A contributor's session: the real MCP setup commands, then an example of the work. */
function ContributorSession() {
  return (
    <figure className={styles.termFigure}>
      {/* One block per line, so a line that wraps on a narrow screen hangs under its own text, not under the prompt. */}
      <pre className={styles.term} aria-label="Example terminal session">
        <span className={styles.termLine}><span className={styles.termDim}>$</span> codex mcp add tanduna --url https://tanduna.com/api/mcp</span>
        <span className={styles.termLine}><span className={styles.termDim}>$</span> codex mcp login tanduna</span>
        <span className={styles.termLine}><span className={styles.termOk}>✓</span> signed in through the browser</span>
        <span className={styles.termLine}><span className={styles.termDim}>$</span> codex &quot;Find a TypeScript quest on Tanduna and read its brief.&quot;</span>
        <span className={styles.termLine}><span className={styles.termDim}>→</span> quest   Export the timeline to WebM</span>
        <span className={styles.termLine}><span className={styles.termDim}>→</span> fence   src/export/** · tests/export/**</span>
        <span className={styles.termLine}><span className={styles.termDim}>→</span> claim   held by you</span>
        <span className={styles.termLine}><span className={styles.termOk}>✓</span> pull request opened from your fork</span>
        <span className={`${styles.termLine} ${styles.termHi}`}>  Tanduna Gauntlet: passed · a maintainer reviews it next</span>
      </pre>
      <figcaption className={styles.note}>Setup commands are real; the quest is an example. Claude Code works the same way.</figcaption>
    </figure>
  );
}

/** A maintainer's view: the pull requests that reached review, and what bounced before it. */
function MaintainerQueue() {
  return (
    <figure className={styles.queue}>
      <div className={styles.queueHead}>
        <b>Ready for your review</b>
        <Tag tone="muted">Example</Tag>
      </div>
      <div className={styles.queueCard}>
        <p className={styles.verdictHead}>
          <span className={styles.verdictPr}>#221</span>
          <span className={styles.verdictTitle}>Export the timeline to WebM</span>
        </p>
        <p className={styles.chips}>
          {GATES.map((gate) => (
            <span key={gate} className={styles.chip}>
              <span aria-hidden="true">✓</span>
              {gate}
            </span>
          ))}
        </p>
        <p className={styles.verdictReason}>Inside the fence · 312 of 400 lines · CI green</p>
      </div>
      <p className={styles.queueFoot}>
        <span className={styles.bounceCount}>2</span>
        bounced before reaching you, each with its reason on GitHub.
      </p>
    </figure>
  );
}

function StateTag({ state }: { state: LandingState }) {
  return state === 'preparing' ? <Tag tone="warning">In preparation</Tag> : <Tag tone="muted">Example</Tag>;
}

/** The lead campaign at full width: cover, identity, plan meter, the next decision and planned tasks. */
function FeaturedCampaign({ campaign }: { campaign: LandingCampaign }) {
  return (
    <article className={styles.lead}>
      <Link href={campaign.href} className={styles.leadCover} {...coverLinkA11y(savedCover(campaign))}>
        <Cover campaign={campaign} priority sizes={LEAD_COVER_SIZES} />
      </Link>
      <div className={styles.leadBody}>
        <p className={styles.leadEyebrow}>
          <StateTag state={campaign.state} />
          {campaign.owner ? <span>by {campaign.owner}</span> : null}
        </p>
        <h3 id="featured-title" className={styles.leadName}>
          <Link href={campaign.href}>{campaign.name}</Link>
        </h3>
        <p className={styles.leadTagline}>{campaign.tagline}</p>
        {campaign.excerpt ? (
          <p className={styles.leadExcerpt}>
            <InlineMarkdown text={campaign.excerpt} />
          </p>
        ) : null}
        <PlanMeter plan={campaign.plan} size="lg" originalTotal={campaign.originalTaskCount ?? null} />
        <dl className={styles.facts}>
          <div>
            <dt>Contributors</dt>
            <dd>{campaign.members}</dd>
          </div>
          <div>
            <dt>Releases</dt>
            <dd>{campaign.releases}</dd>
          </div>
          <div>
            <dt>Open quests</dt>
            <dd>{campaign.plan.open + campaign.plan.active}</dd>
          </div>
          {campaign.openDecisions > 0 ? (
            <div>
              <dt>Open decisions</dt>
              <dd>{campaign.openDecisions}</dd>
            </div>
          ) : null}
        </dl>
        {campaign.nextDecision ? (
          <p className={styles.next}>
            <span className={styles.nextLabel}>Next decision</span>
            <Link href={campaign.nextDecision.href} className={styles.nextLink}>
              {campaign.nextDecision.title}
            </Link>
          </p>
        ) : null}
        <div className={styles.leadActions}>
          <Link href={campaign.href} className={`${styles.btn} ${styles.btnInk}`}>
            View campaign
          </Link>
          {campaign.plan.open + campaign.plan.active > 0 ? (
            <Link href={campaign.tasksHref} className={`${styles.btn} ${styles.btnOutline}`}>
              Take a quest
            </Link>
          ) : campaign.nextDecision ? (
            <Link href={campaign.nextDecision.href} className={`${styles.btn} ${styles.btnOutline}`}>
              Read the open poll
            </Link>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/** One campaign in the grid: cover, identity, plan meter and the facts a supporter scans first. */
function CampaignCard({ campaign }: { campaign: LandingCampaign }) {
  return (
    <li className={styles.card}>
      <Link href={campaign.href} className={styles.cardCover} {...coverLinkA11y(savedCover(campaign))}>
        <Cover campaign={campaign} sizes={CARD_COVER_SIZES} />
      </Link>
      <div className={styles.cardBody}>
        <h4 className={styles.cardName}>
          <Link href={campaign.href}>{campaign.name}</Link>
        </h4>
        <p className={styles.cardTagline}>{campaign.tagline}</p>
        <PlanMeter plan={campaign.plan} size="sm" originalTotal={campaign.originalTaskCount ?? null} />
        <p className={styles.cardFacts}>
          <span>{plural(campaign.members, 'contributor')}</span>
          {campaign.openDecisions > 0 ? <span>{plural(campaign.openDecisions, 'open decision')}</span> : null}
        </p>
      </div>
    </li>
  );
}
