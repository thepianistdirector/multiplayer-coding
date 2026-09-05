import Link from 'next/link';
import { AgentSetupButton } from '../components/tanduna/AgentSetupButton';
import type {
  AppContract,
  Project,
  ProjectWorkspaceView,
  ProposalSummary,
  ScopedProposalView,
  TaskSummary,
} from '@multiplayer/server';
import { Mark } from '../components/Mark';
import { Empty } from '../components/tanduna/Empty';
import { SiteFrame, type Viewer } from '../components/tanduna/Frame';
import { Icon } from '../components/tanduna/Icon';
import {
  CampaignArt,
  DEMO_EXAMPLE_SLUGS,
  HowArt,
  PREPARED_CAMPAIGN_SLUGS,
} from '../components/tanduna/LandingCampaignArt';
import {
  LandingCampaignStage,
  StateTag,
  type StageCampaign,
  type StageState,
  type StageStory,
} from '../components/tanduna/LandingCampaignStage';
import { parseBlocks } from '../components/tanduna/PlainMarkdown';
import styles from '../components/tanduna/PublicCrowdfundingLanding.module.css';
import { Showcase, type Presentation } from '../components/tanduna/Showcase';
import { Tag } from '../components/tanduna/Tag';
import { isOpenProposal, isOpenTask, plural } from '../components/tanduna/labels';
import { currentActor } from '../lib/actor';
import { getApp } from '../lib/app-instance';
import { formatTokenRange } from '../lib/poll-form';
import {
  getScopedChannel,
  getScopedProposalView,
  listProjectProposals,
  listProjectPulls,
  listProjectReleases,
  listProjectTasks,
  loadProjectWorkspace,
} from '../lib/scoped';

/** Saved public rows behind one featured project. Read anonymously; nothing is invented. */
type Loaded = {
  project: Project;
  proposals: ProposalSummary[];
  tasks: TaskSummary[];
  workspace: ProjectWorkspaceView;
  /** Full poll views for a bounded, stably ordered subset of the proposals: planning polls first. */
  views: ScopedProposalView[];
};

/** Full poll views read per project. */
const VIEW_LIMIT = 6;

/**
 * Which saved public rows may appear on the landing, and as what. Only the four
 * prepared open-source plans are featured; only the four named seed records may
 * stand in as examples when none of them is saved. Any other public record stays
 * on Explore. Nothing about kind, license, links or repositories is inferred: a
 * Public setting on Tanduna is visibility, not eligibility.
 */
function selectFeatured(publicProjects: Project[]): { projects: Project[]; state: StageState } {
  const bySlug = new Map(publicProjects.map((project) => [project.slug, project]));
  const pick = (slugs: readonly string[]) =>
    slugs.map((slug) => bySlug.get(slug)).filter((project): project is Project => project !== undefined);
  const prepared = pick(PREPARED_CAMPAIGN_SLUGS);
  if (prepared.length > 0) return { projects: prepared, state: 'preparing' };
  return { projects: pick(DEMO_EXAMPLE_SLUGS), state: 'example' };
}

export default async function LandingPage() {
  const app = await getApp();
  const user = await currentActor();
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  // Anonymous enumeration on purpose: the landing only ever reads publicly discoverable projects.
  const publicProjects = await app.searchProjects(null);
  const featured = selectFeatured(publicProjects);
  // One project at a time, in the featured order: each project's rows are read and
  // checked against that project before the next one starts, so no entry can carry
  // another project's tasks, polls or links.
  const loaded: Loaded[] = [];
  for (const project of featured.projects) loaded.push(await loadCampaign(app, project));
  const campaigns = loaded.map((entry) => toStageCampaign(entry, featured.state));
  const presentation = await choosePresentation(app, loaded);
  const preparing = featured.state === 'preparing';
  const showcaseCaption = presentation
    ? preparing
      ? `A planning poll from ${presentation.project.name}. Every control opens the real page.`
      : `A poll from ${presentation.project.name}, a seed example.`
    : undefined;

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
                    <StateTag state={featured.state} />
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

/**
 * Saved rows behind a featured project, read anonymously so only public data is
 * used. Every list is checked against the project it was requested for: a task
 * must carry this project's id and each scoped read must name this project's
 * slug. Anything else is dropped and logged rather than shown under the wrong
 * name, so a link on the landing can never point at another project.
 */
async function loadCampaign(app: AppContract, project: Project): Promise<Loaded> {
  const [taskList, proposalList, workspace] = await Promise.all([
    listProjectTasks(app, project.slug, null),
    listProjectProposals(app, project.slug, null),
    loadProjectWorkspace(app, project.slug, null),
  ]);
  const tasks = sameProject('tasks', project, taskList.project)
    ? taskList.tasks.filter((task) => {
        const ok = task.projectId === project.id;
        if (!ok) console.warn(`[landing] task ${task.id} listed under ${project.slug} belongs to project ${task.projectId}`);
        return ok;
      })
    : [];
  const proposals = sameProject('proposals', project, proposalList.project) ? proposalList.proposals : [];
  // The summary list carries no timestamp and no promised order, so the bound is
  // applied to a stable order: planning polls first, then the rest, each sorted by id.
  const chosen = [...proposals].sort(compareProposals).slice(0, VIEW_LIMIT);
  const views: ScopedProposalView[] = [];
  for (const proposal of chosen) {
    const view = await getScopedProposalView(app, project.slug, proposal.id, null);
    if (sameProject(`poll ${proposal.id}`, project, view.project)) views.push(view);
  }
  return { project, proposals, tasks, workspace, views };
}

/** True when a scoped read came back for the project it was requested for; otherwise logs and returns false. */
function sameProject(what: string, requested: Project, returned: Pick<Project, 'slug'> | undefined): boolean {
  if (!returned || returned.slug === requested.slug) return true;
  console.warn(`[landing] ${what} for ${requested.slug} came back for ${returned.slug}; dropped`);
  return false;
}

/** DISCUSSION or VOTING before closed; ties broken by id so the pick never depends on list order. */
function compareProposals(a: ProposalSummary, b: ProposalSummary): number {
  const openA = isOpenProposal(a.status) ? 0 : 1;
  const openB = isOpenProposal(b.status) ? 0 : 1;
  return openA - openB || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Story blocks from the saved description: up to two paragraphs with the heading
 * that introduced them. A first paragraph that only repeats the tagline is skipped.
 * The text keeps its inline Markdown; the stage renders it through the shared
 * inline pass, so saved links and code read as links and code there too.
 */
function storyBlocks(project: Project): StageStory[] {
  const blocks = parseBlocks(project.descriptionMarkdown);
  const tagline = project.tagline.trim().toLowerCase();
  const story: StageStory[] = [];
  let heading: string | null = null;
  for (const block of blocks) {
    if (block.kind === 'heading') {
      heading = block.text;
      continue;
    }
    const text = (block.kind === 'list' ? block.items.join(' · ') : block.text).trim();
    if (text && text.toLowerCase() !== tagline) story.push({ heading, text });
    heading = null;
    if (story.length === 2) break;
  }
  return story;
}

/** Every link in a stage campaign is built here, from this entry's project slug and nothing else. */
function toStageCampaign(entry: Loaded, state: StageState): StageCampaign {
  const { project, proposals, tasks, workspace, views } = entry;
  const slug = project.slug;
  // Planned work is every saved task that is not done or cancelled.
  const planned = tasks.filter((task) => isOpenTask(task.status));
  // Planning polls are proposals still in DISCUSSION or VOTING; each poll page shows its own real status.
  const planningPolls = proposals.filter((proposal) => isOpenProposal(proposal.status)).length;
  const owner = workspace.members.find((member) => member.role === 'OWNER')?.displayName ?? null;
  // The next decision is the first planning poll in the stable order; failing that, the richest saved poll.
  const nextView =
    views.find((view) => isOpenProposal(view.proposal.status)) ?? [...views].sort(compareViews)[0] ?? null;
  return {
    slug,
    name: project.name,
    tagline: project.tagline,
    owner,
    state,
    href: `/projects/${slug}`,
    tasksHref: `/p/${slug}/tasks`,
    story: storyBlocks(project),
    poll: nextView
      ? {
          title: nextView.proposal.title,
          status: nextView.proposal.status,
          href: `/p/${slug}/proposals/${nextView.proposal.id}`,
          options: nextView.options.map((option) => ({
            label: option.label,
            estimate: option.estimatedTokens
              ? formatTokenRange(option.estimatedTokens.min, option.estimatedTokens.max)
              : null,
          })),
        }
      : null,
    tasks: planned.slice(0, 4).map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      revision: task.revision,
      acceptance: [...task.acceptanceCriteria],
      // Public task page; the Markdown attachment stays on the implemented brief route.
      href: `/projects/${slug}/tasks/${task.id}`,
      briefHref: `/p/${slug}/tasks/${task.id}/brief`,
    })),
    plannedTasks: planned.length,
    planningPolls,
    members: workspace.members.length,
  };
}

/**
 * How much a poll shows a visitor: structured options with estimates and risks
 * first, then a recorded recommendation, then an open vote, then turnout. No poll
 * is chosen by id; the richest public one wins wherever it lives.
 */
function pollScore(view: ScopedProposalView): number {
  const { options, proposal } = view;
  const anyEstimate = options.some((option) => option.estimatedTokens !== null);
  const anyRisk = options.some((option) => option.risks.length > 0);
  const structured = options.some((option) => option.explanation.trim().length > 0);
  const status = proposal.status;
  return (
    (anyEstimate ? 100 : 0) +
    (structured ? 50 : 0) +
    (anyRisk ? 20 : 0) +
    (proposal.advisory ? 20 : 0) +
    (status === 'VOTING' ? 10 : status === 'DISCUSSION' ? 6 : 0) +
    Math.min(view.totalVotes, 5) +
    Math.min(options.length, 4)
  );
}

/** Richest first; equal scores fall back to the proposal id so the pick is stable across renders. */
function compareViews(a: ScopedProposalView, b: ScopedProposalView): number {
  return pollScore(b) - pollScore(a) || (a.proposal.id < b.proposal.id ? -1 : a.proposal.id > b.proposal.id ? 1 : 0);
}

/**
 * Richest public poll across the featured projects, reusing the poll views
 * already loaded. Pulls, releases and the busiest channel are read for the
 * chosen project only, all with a null viewer.
 */
async function choosePresentation(app: AppContract, loaded: Loaded[]): Promise<Presentation | null> {
  let best: { entry: Loaded; view: ScopedProposalView } | null = null;
  for (const entry of loaded) {
    for (const view of entry.views) {
      if (!best || compareViews(view, best.view) < 0) best = { entry, view };
    }
  }
  if (!best) return null;
  const { entry, view } = best;
  const { project, workspace } = entry;
  const [pullList, releaseList] = await Promise.all([
    listProjectPulls(app, project.slug, null),
    listProjectReleases(app, project.slug, null),
  ]);
  // The channel with the most messages carries the discussion facts inside the showcase.
  let thread: Presentation['thread'] = null;
  for (const channel of workspace.channels.slice(0, 4)) {
    const { messages } = await getScopedChannel(app, project.slug, channel.id, null);
    if (!thread || messages.length > thread.messages.length) thread = { channel, messages };
  }
  if (thread && thread.messages.length === 0) thread = null;
  return {
    project: {
      slug: project.slug,
      name: project.name,
      tagline: project.tagline,
      kind: project.kind,
      visibility: project.visibility,
    },
    channels: workspace.channels,
    memberCount: workspace.members.length,
    view,
    thread,
    tasks: entry.tasks,
    pulls: pullList.pulls,
    releases: releaseList.releases,
  };
}
