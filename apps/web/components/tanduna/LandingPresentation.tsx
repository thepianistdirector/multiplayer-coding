'use client';

import Link from 'next/link';
import { AgentSetupButton } from './AgentSetupButton';
import { Mark } from '../Mark';
import { Empty } from './Empty';
import { SiteFrame, type Viewer } from './Frame';
import { Icon } from './Icon';
import { CampaignArt, HowArt } from './LandingCampaignArt';
import { LandingCampaignStage, StateTag, type StageCampaign, type StageState } from './LandingCampaignStage';
import styles from './PublicCrowdfundingLanding.module.css';
import { Showcase, type Presentation } from './Showcase';
import { Tag } from './Tag';
import { plural } from './labels';

/** Resolve the presentation from plain saved data, without partially streamed JSX descendants. */
export function LandingPresentation({ viewer, campaigns, presentation, preparing, showcaseCaption, featuredState }: {
  viewer: Viewer;
  campaigns: StageCampaign[];
  presentation: Presentation | null;
  preparing: boolean;
  featuredState: StageState;
  showcaseCaption?: string | undefined;
}) {
  return (
    <SiteFrame viewer={viewer}>
      <main>
        <section className={cx('td-hero', styles.hero)} aria-labelledby="hero-title">
          <div className="td-wrap">
            <div className={styles.heroCopy}>
              <h1 id="hero-title" className={styles.heroTitle}>
                Back open source with your agents.
              </h1>
              <p className={styles.heroLede}>
                Join a project, vote on its next steps, and take a task with your own coding agent. Maintainers review the pull request.
              </p>
              <div className={styles.heroActions}>
                <Link href="/explore" className={cx('td-btn td-btn-hero', styles.heroPrimary)}>
                  Explore projects
                </Link>
                <a href="#how" className={cx('td-btn td-btn-ghost td-btn-lg', styles.heroSecondary)}>
                  How it works
                  <Icon name="arrow-right" size={14} />
                </a>
              </div>
              <p className={styles.heroFacts}>
                Free to join, discuss and vote · <Link href="/guide">Getting started</Link>
              </p>
            </div>

            <div className={styles.stageWrap}>
              {campaigns.length > 0 ? (
                <LandingCampaignStage campaigns={campaigns} />
              ) : (
                <div className={styles.stage}>
                  <div className={styles.stageEmpty}>
                    <Empty
                      title="No project plans yet."
                      body="Saved project plans appear here first, marked In preparation. Crowdfunding is not open."
                      actions={
                        viewer ? (
                          <Link href="/app/projects/new" className="td-btn td-btn-sm">
                            New project
                          </Link>
                        ) : (
                          <>
                            <Link href="/auth/sign-in" className="td-btn td-btn-sm">
                              Sign in
                            </Link>
                            <Link href="/auth/sign-up" className="td-btn td-btn-ghost td-btn-sm">
                              Create account
                            </Link>
                          </>
                        )
                      }
                    />
                  </div>
                </div>
              )}
              <p className={styles.stageCaption}>
                {campaigns.length === 0
                  ? 'Nothing is shown until a project plan is saved.'
                  : preparing
                    ? 'Four projects in preparation. Pick one to see its plan.'
                    : 'Example projects from seed data.'}
              </p>
            </div>
          </div>
        </section>

        <section id="how" className={cx('td-band', styles.anchor)} aria-labelledby="how-title">
          <div className="td-wrap">
            <div className="td-band-head">
              <h2 id="how-title" className="td-h2">
                Open source, your agent, a person’s review.
              </h2>
              <p className="td-band-lede">
                A campaign is an open-source project with a public GitHub repository. Its next goal becomes tasks
                a coding agent can take on. The maintainer stays between the work and the merge.
              </p>
            </div>
            <div className={cx('td-band-body', styles.howGrid)}>
              <div className={styles.howCol}>
                <HowArt kind="goal" />
                <h3 className={styles.howColTitle}>Find a goal</h3>
                <p className={styles.howColText}>
                  Every project states what it is building, the next decision, and the tasks that get it there.
                </p>
                <Link href="/explore" className={styles.howColLink}>
                  Explore projects
                  <Icon name="arrow-right" size={12} />
                </Link>
              </div>
              <div className={styles.howCol}>
                <HowArt kind="choose" />
                <h3 className={styles.howColTitle}>Choose how to help</h3>
                <div className={styles.howPaths}>
                  <div className={styles.howPath}>
                    <p className={styles.howPathTitle}>Choose a task</p>
                    <p className={styles.howColText}>
                      Take a feature, fix or review. Download its brief and hand it to your agent.
                    </p>
                  </div>
                  <div className={styles.howPath}>
                    <p className={styles.howPathTitle}>
                      Connect through MCP
                      <Tag tone="neutral">Beta</Tag>
                    </p>
                    <p className={styles.howColText}>
                      Authenticated MCP lets your agent read projects, tasks and proposals and use supported actions as your account.
                      Use the setup brief with Codex or Claude Code; complete your sign-in in your own browser or terminal.
                    </p>
                    <Link href="/guide/connect-through-mcp" className={styles.howColLink}>
                      Set up MCP
                      <Icon name="arrow-right" size={12} />
                    </Link>
                    <AgentSetupButton />
                  </div>
                  <div className={styles.howPath}>
                    <p className={styles.howPathTitle}>
                      Pledge capacity
                      <Tag tone="info">Upcoming</Tag>
                    </p>
                    <p className={styles.howColText}>
                      Capacity pledging and automatic task dispatch are upcoming.
                    </p>
                  </div>
                </div>
                <Link href="/guide" className={styles.howColLink}>
                  How contributions work
                  <Icon name="arrow-right" size={12} />
                </Link>
              </div>
              <div className={styles.howCol}>
                <HowArt kind="review" />
                <h3 className={styles.howColTitle}>A person accepts the work</h3>
                <p className={styles.howColText}>
                  Work arrives as a pull request on GitHub. The maintainer accepts or returns it. Supporters vote on
                  what comes next.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="td-band" aria-labelledby="campaigns-title">
          <div className="td-wrap">
            <div className="td-band-head">
              <div>
                {campaigns.length > 0 ? (
                  <div className="td-tags mb-3">
                    <StateTag state={featuredState} />
                  </div>
                ) : null}
                <h2 id="campaigns-title" className="td-h2">
                  {campaigns.length === 0 ? 'Projects.' : preparing ? 'Projects in preparation.' : 'Example projects.'}
                </h2>
              </div>
              <p className="td-band-lede">
                {campaigns.length === 0
                  ? 'Saved project plans appear here first.'
                  : preparing
                    ? 'New open-source projects, planned from zero. Read their plans and choose where to help.'
                    : 'Seed projects that show the shape of a campaign.'}
              </p>
            </div>
            <div className="td-band-body">
              {campaigns.length > 0 ? (
                <ul className={styles.campaignGrid}>
                  {campaigns.map((campaign) => (
                    <CampaignCard key={campaign.slug} campaign={campaign} />
                  ))}
                </ul>
              ) : (
                <Empty title="No project plans yet." body="Saved project plans appear here from saved data." />
              )}
              <div className={styles.campaignMore}>
                <Link href="/explore" className="td-btn td-btn-sm">
                  All public projects
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="td-band" aria-labelledby="decide-title">
          <div className="td-wrap">
            <div className="td-band-head">
              <h2 id="decide-title" className="td-h2">
                Supporters steer the plan.
              </h2>
              <p className="td-band-lede">
                Polls compare proposal options, estimates and risks. Members vote; maintainers record a separate decision.
              </p>
            </div>
            <div className="td-band-body">
              <ul className={styles.steer} aria-label="How voting works">
                <li className={styles.steerItem}>
                  <h3 className={styles.steerTitle}>Who votes</h3>
                  <p className={styles.steerText}>
                    Eligible project members. The roster and every voter’s power freeze when voting opens; later role changes do not change that poll.
                  </p>
                </li>
                <li className={styles.steerItem}>
                  <h3 className={styles.steerTitle}>What a ballot counts</h3>
                  <p className={styles.steerText}>
                    Every ballot starts at <b>1</b>. Projects can add capped weight for roles and time on the
                    project. Weight for confirmed contributions is upcoming. Pledged capacity never adds weight.
                  </p>
                </li>
                <li className={styles.steerItem}>
                  <h3 className={styles.steerTitle}>Who decides</h3>
                  <p className={styles.steerText}>
                    The tally is a signal. A maintainer records the decision, and only a person can accept work.
                  </p>
                </li>
              </ul>
              <p className="mt-4">
                <Link href="/guide/how-voting-works" className={styles.howColLink}>
                  How voting power works
                  <Icon name="arrow-right" size={12} />
                </Link>
              </p>
              <div className={styles.sceneHost}>
                <Showcase presentation={presentation} caption={showcaseCaption} />
              </div>
            </div>
          </div>
        </section>

        <section className="td-band" aria-labelledby="creators-title">
          <div className="td-wrap">
            <div className="td-band-head">
              <div>
                <div className="td-tags mb-3">
                  <Tag tone="info">Upcoming creator plans</Tag>
                </div>
                <h2 id="creators-title" className="td-h2">
                  Start during beta. Keep it free.
                </h2>
              </div>
              <p className="td-band-lede">
                All public projects created during beta stay free. After beta, publishing new projects requires a paid creator account.
                Payments are not active now.
              </p>
            </div>
            <ul className={cx('td-band-body', styles.plans)}>
              <li className={styles.plan}>
                <p className={styles.planName}>Public projects created during beta</p>
                <p className={styles.planPrice}>$0</p>
                <p className={styles.planDetail}>Stay free after beta, too.</p>
              </li>
              <li className={cx(styles.plan, styles.planLead)}>
                <p className={styles.planName}>After beta · planned creator price</p>
                <p className={styles.planPrice}>
                  $25 <small>per month</small>
                </p>
                <p className={styles.planDetail}>Planned capacity: 3 active published projects.</p>
              </li>
              <li className={styles.plan}>
                <p className={styles.planName}>After beta · planned additional project</p>
                <p className={styles.planPrice}>
                  $10 <small>per month, each</small>
                </p>
                <p className={styles.planDetail}>Planned price per additional published project.</p>
              </li>
            </ul>
            <ul className={styles.planNotes}>
              <li>Prices and capacity describe future plans. No payment or paid creator plan starts during beta.</li>
              <li>Joining, following, discussing and voting stay free.</li>
              <li>A campaign needs a public GitHub repository and an open-source license.</li>
              <li>
                {viewer ? (
                  <>
                    Start from your workspace: <Link href="/app/projects/new">New project</Link>.
                  </>
                ) : (
                  <>
                    <Link href="/auth/sign-up">Create an account</Link> to start a project.
                  </>
                )}
              </li>
            </ul>
          </div>
        </section>
      </main>
      <footer className="td-footer">
        <div className="td-wrap td-footer-grid">
          <div>
            <p className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
              <Mark size={18} tone="mono" />
              <span className="font-semibold text-[var(--text-primary)]">Tanduna</span>
            </p>
            <p>Give your ideas a team.</p>
            <p>© 2026 Tanduna · Public beta</p>
          </div>
          <nav aria-label="Footer" className="td-footer-links">
            <Link href="/explore">Explore</Link>
            <Link href="/jams">Jams</Link>
            <Link href="/guide">Getting started</Link>
            {viewer ? (
              <Link href="/app">Home</Link>
            ) : (
              <>
                <Link href="/auth/sign-in">Sign in</Link>
                <Link href="/auth/sign-up">Create account</Link>
              </>
            )}
          </nav>
        </div>
      </footer>
    </SiteFrame>
  );
}

function cx(...parts: Array<string | undefined>): string {
  return parts.filter((part): part is string => Boolean(part)).join(' ');
}

/** One featured project: concept art, state, owner, purpose, the next decision or task, and real counts. The name is the only link. */
function CampaignCard({ campaign }: { campaign: StageCampaign }) {
  const nextTask = campaign.tasks[0] ?? null;
  return (
    <li className={styles.campaignCard}>
      <CampaignArt
        campaign={{
          slug: campaign.slug,
          name: campaign.name,
          tagline: campaign.tagline,
          tasks: campaign.tasks.map((task) => ({ id: task.id, title: task.title, status: task.status })),
          pollTitle: campaign.poll?.title ?? null,
        }}
        variant="card"
      />
      <div className={styles.campaignBody}>
        <div className="td-tags">
          <StateTag state={campaign.state} />
          {campaign.owner ? <span className={styles.campaignBy}>by {campaign.owner}</span> : null}
        </div>
        <h3 className={styles.campaignName}>
          <Link href={campaign.href} className={styles.campaignLink}>
            {campaign.name}
          </Link>
        </h3>
        {campaign.tagline ? <p className={styles.campaignTagline}>{campaign.tagline}</p> : null}
        <p className={styles.campaignNext}>
          {campaign.poll ? (
            <>
              <span className={styles.campaignNextLabel}>Next decision</span>
              {campaign.poll.title}
            </>
          ) : nextTask ? (
            <>
              <span className={styles.campaignNextLabel}>Next task</span>
              {nextTask.title}
            </>
          ) : (
            <>
              <span className={styles.campaignNextLabel}>Plan</span>
              No tasks saved yet
            </>
          )}
        </p>
        <p className={styles.campaignFacts}>
          {plural(campaign.plannedTasks, 'planned task')} · {plural(campaign.planningPolls, 'planning poll')} ·{' '}
          {plural(campaign.members, 'member')}
        </p>
      </div>
    </li>
  );
}
