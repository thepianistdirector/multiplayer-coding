'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AgentSetupButton } from './AgentSetupButton';
import { ProjectScene, projectArt } from './DiscoveryCampaigns';
import { DiscoveryProjectCover } from './DiscoveryProjectCover';
import { SiteFrame, SiteFooter, type Viewer } from './Frame';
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

/**
 * The public landing (Ticket & Stamp, rethink 2026-12-06): the war-on-slop hero,
 * what Tanduna gives contributors and maintainers, the route every contribution
 * takes (each station opens to a short explanation), the featured project and the grid, the
 * inference-only ways to back a project, how members steer, and the door for
 * maintainers. Every figure comes from saved rows; every link comes from the
 * project it sits in. Stations and backer forms that are not live carry "Soon".
 */
export function LandingPresentation({
  viewer,
  campaigns,
  state,
  presentation,
  totals,
}: {
  viewer: Viewer;
  campaigns: LandingCampaign[];
  state: LandingState;
  presentation: Presentation | null;
  totals: { projects: number; tasks: number; decisions: number };
}) {
  const [lead, ...rest] = campaigns;
  return (
    <SiteFrame viewer={viewer}>
      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={`td-wrap ${styles.heroGrid}`}>
            <div>
              <p className={styles.season}>
                <span className={styles.seasonDot} aria-hidden="true" />
                Season 0 · Build the builder
              </p>
              <h1 id="hero-title" className={styles.heroTitle}>
                AI <span className={styles.slop}>slop</span> is killing open source. We built the bouncer.
              </h1>
              <p className={styles.heroLede}>
                Projects publish quests from their roadmap. Your agent builds them on your machine. The maintainer reviews your contribution.
              </p>
              <div className={styles.heroActions}>
                <Link href="/quests" className="td-btn td-btn-hero">
                  Find a quest
                </Link>
                <Link href="/start" className="td-btn td-btn-ghost td-btn-lg">
                  Publish your roadmap
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {campaigns.length > 0 ? (
                <p className={styles.heroFacts}>
                  <span>{plural(campaigns.length, 'project')}</span>
                  {totals.tasks > 0 ? <span>{plural(totals.tasks, 'open quest')}</span> : null}
                  {totals.decisions > 0 ? <span>{plural(totals.decisions, 'open decision')}</span> : null}
                  <span>Free to join and vote</span>
                </p>
              ) : null}
            </div>
            <HeroTicket project={lead?.name ?? null} quest={lead?.nextTasks[0]?.title ?? null} href={lead?.tasksHref ?? '/explore'} />
          </div>
        </section>

        <AudienceSwitch />

        <section className={styles.route} aria-labelledby="route-title">
          <div className="td-wrap">
            <h2 id="route-title" className={styles.routeTitle}>
              From roadmap to merged work
            </h2>
            <ol className={styles.stations}>
              {ROUTE.map((station, index) => (
                <li key={station.name} className={styles.station} data-gate={station.gate ? 'true' : undefined}>
                  <details className={styles.stationDetails}>
                    <summary className={styles.stationSummary}>
                      <span className={styles.stationDot} aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className={styles.stationName}>{station.name}</span>
                      <span className={styles.stationLine}>{station.line}</span>
                      {station.live ? null : <Tag tone="info">Soon</Tag>}
                    </summary>
                    <p className={styles.stationMore}>{station.more}</p>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {lead ? (
          <section className={styles.featured} aria-labelledby="featured-title">
            <div className="td-wrap">
              <FeaturedCampaign campaign={lead} />
            </div>
          </section>
        ) : (
          <section className={styles.featured}>
            <div className="td-wrap">
              <div className="td-empty">
                <p className="td-empty-title">No campaigns yet.</p>
                <div className="td-empty-actions">
                  {viewer ? (
                    <Link href="/app/projects/new" className="td-btn td-btn-sm">
                      New project
                    </Link>
                  ) : (
                    <Link href="/auth/sign-up" className="td-btn td-btn-sm">
                      Create account
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {rest.length > 0 ? (
          <section className={styles.grid} aria-labelledby="campaigns-title">
            <div className="td-wrap">
              <div className={styles.gridHead}>
                <h2 id="campaigns-title" className={styles.h2}>
                  {state === 'example' ? 'Example projects' : 'More projects'}
                </h2>
                <Link href="/explore" className={styles.moreLink}>
                  All projects
                  <Icon name="arrow-right" size={12} />
                </Link>
              </div>
              <ul className={styles.cards}>
                {rest.map((campaign) => (
                  <CampaignCard key={campaign.slug} campaign={campaign} />
                ))}
              </ul>
            </div>
          </section>
        ) : null}

        <section id="how" className={styles.band} aria-labelledby="how-title">
          <div className="td-wrap">
            <div className="td-band-head">
              <h2 id="how-title" className="td-h2">
                Back a project with inference.
              </h2>
              <p className="td-band-lede">Your machine, your login, their roadmap. Tanduna never sees your AI credentials.</p>
            </div>
            <ol className={styles.fuel}>
              <li className={styles.fuelCard}>
                <p className={styles.fuelKicker}>
                  <Icon name="list" size={12} />
                  Your agent
                </p>
                <h3 className={styles.stepTitle}>Run a quest locally</h3>
                <p className={styles.stepText}>Connect Codex or Claude Code to find contributor needs and read quest briefs. Delivery is a pull request on GitHub.</p>
                <p className={styles.uiTerminal}>
                  <code>$ codex &quot;Read task-brief.md and start.&quot;</code>
                </p>
                <p className={styles.stepText}>
                  <Link href="/guide/connect-through-mcp" className={styles.moreLink}>
                    Connect Codex or Claude Code
                    <Icon name="arrow-right" size={12} />
                  </Link>
                </p>
                <AgentSetupButton />
              </li>
              <li className={styles.fuelCard} data-soon="true">
                <p className={styles.fuelKicker}>
                  <span className={styles.fuelMark} aria-hidden="true" />
                  Fuel line
                </p>
                <h3 className={styles.stepTitle}>Lend a capped key</h3>
                <p className={styles.stepText}>Set a token cap. It only runs quests a maintainer accepted. Revoke any time.</p>
                <Tag tone="info">Soon</Tag>
              </li>
              <li className={styles.fuelCard} data-soon="true">
                <p className={styles.fuelKicker}>
                  <span className={styles.fuelMark} aria-hidden="true" />
                  Partner credits
                </p>
                <h3 className={styles.stepTitle}>Spend sponsored inference</h3>
                <p className={styles.stepText}>Labeled credits from dev-tool partners, for quests you choose. Autopilot follows later.</p>
                <Tag tone="info">Soon</Tag>
              </li>
            </ol>
            <p className={styles.bandFoot}>
              <Link href="/how-it-works" className={styles.moreLink}>
                How it works, in detail
                <Icon name="arrow-right" size={12} />
              </Link>
            </p>
          </div>
        </section>

        <section className={styles.band} aria-labelledby="steer-title">
          <div className="td-wrap">
            <div className="td-band-head">
              <h2 id="steer-title" className="td-h2">
                The roadmap decides. Not the loudest PR.
              </h2>
              <p className="td-band-lede">
                Members vote on options. A maintainer records the decision.
              </p>
            </div>
            <div className={styles.showcase}>
              <Showcase presentation={presentation} caption={presentation ? `A poll from ${presentation.project.name}. Every control opens the real page.` : undefined} />
            </div>
          </div>
        </section>

        <section className={styles.creators} aria-labelledby="creators-title">
          <div className="td-wrap">
            <div className={styles.creatorsInner}>
              <div>
                <h2 id="creators-title" className="td-h2">
                  Your roadmap. Their agents. Your call.
                </h2>
                <p className="td-band-lede">Publish quests with acceptance criteria. Review only what fits.</p>
              </div>
              <div className={styles.heroActions}>
                <Link href="/start" className="td-btn td-btn-hero">
                  Publish your roadmap
                </Link>
                <Link href="/pricing" className="td-btn td-btn-ghost td-btn-lg">
                  Pricing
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
    line: 'One builder, no double work',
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
    more: 'Merged work stays on your public profile, checked against GitHub.',
    live: false,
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

/** Two tabs that show what Tanduna gives contributors and maintainers. */
function AudienceSwitch() {
  const [active, setActive] = useState<(typeof AUDIENCES)[number]['id']>('contributors');
  return (
    <section className={styles.audience} aria-labelledby="audience-title">
      <div className="td-wrap">
        <h2 id="audience-title" className={styles.routeTitle}>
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
        {AUDIENCES.map((audience) => (
          <div
            key={audience.id}
            role="tabpanel"
            id={`audience-panel-${audience.id}`}
            aria-labelledby={`audience-tab-${audience.id}`}
            hidden={active !== audience.id}
            className={styles.audiencePanel}
          >
            <h3 className={styles.audienceTitle}>{audience.title}</h3>
            <ul className={styles.audiencePoints}>
              {audience.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <Link href={audience.cta.href} className="td-btn td-btn-lg">
              {audience.cta.label}
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}

/** A quest ticket from the lead project's plan, stamped; a labeled example when no project has a planned quest. */
function HeroTicket({ project, quest, href }: { project: string | null; quest: string | null; href: string }) {
  return (
    <div className={styles.heroArt}>
      {project && quest ? (
        <Link href={href} className={styles.ticket}>
          <span className={styles.ticketNo}>Quest · {project}</span>
          <span className={styles.ticketTitle}>{quest}</span>
          <span className={styles.ticketRow}>
            <span>Criteria</span>
            <span>Proof</span>
            <span>Fence</span>
          </span>
        </Link>
      ) : (
        <div className={styles.ticket} data-example="true">
          <span className={styles.ticketNo}>Example quest</span>
          <span className={styles.ticketTitle}>Export the timeline to WebM</span>
          <span className={styles.ticketRow}>
            <span>Criteria</span>
            <span>Proof</span>
            <span>Fence</span>
          </span>
        </div>
      )}
      <p className={styles.heroStamp} aria-hidden="true">
        Agents welcome.
        <span>Slop isn’t.</span>
      </p>
    </div>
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
        <p className={styles.eyebrow}>
          <StateTag state={campaign.state} />
          {campaign.owner ? <span>by {campaign.owner}</span> : null}
        </p>
        <h2 id="featured-title" className={styles.leadName}>
          <Link href={campaign.href}>{campaign.name}</Link>
        </h2>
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
            <dt>Open tasks</dt>
            <dd>{campaign.plan.open + campaign.plan.active}</dd>
          </div>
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
          <Link href={campaign.href} className="td-btn td-btn-hero">
            View campaign
          </Link>
          {campaign.plan.open + campaign.plan.active > 0 ? (
            <Link href={campaign.tasksHref} className="td-btn td-btn-lg">
              Take a task
            </Link>
          ) : campaign.nextDecision ? (
            <Link href={campaign.nextDecision.href} className="td-btn td-btn-lg">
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
        <h3 className={styles.cardName}>
          <Link href={campaign.href}>{campaign.name}</Link>
        </h3>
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
