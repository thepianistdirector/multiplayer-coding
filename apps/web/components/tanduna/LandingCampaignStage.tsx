'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CampaignArt } from './LandingCampaignArt';
import { Icon } from './Icon';
import { InlineMarkdown } from './PlainMarkdown';
import { StatusDot, Tag } from './Tag';
import { plural } from './labels';
import styles from './PublicCrowdfundingLanding.module.css';

/**
 * The landing's product stage: the featured projects, each with its saved story,
 * a saved poll and planned tasks, and a three-step walkthrough of how a supporter
 * would help once the project's crowdfunding opens. The walkthrough runs on the
 * project's actual saved tasks; delivery and allocation states are an
 * explanatory preview of the intended workflow, never live work.
 *
 * Composition, in DOM order and in visual order at every width: a compact
 * project context (state, name, owner, saved tagline, one preparation sentence),
 * then the walkthrough with its path switch in the footer, then the extended
 * story (concept art, saved description, next decision). On wide screens the
 * walkthrough sits left and the story right, so reading order, focus order and
 * source order agree; no CSS reordering is used.
 *
 * Project identity of every link: the tab panel is keyed by the selected
 * project's slug, so switching projects remounts the whole panel instead of
 * patching attributes on elements left over from the previous project. Every
 * href inside the panel is read from the selected campaign at render time, and
 * the panel carries `data-project` so a rendered page can be checked directly.
 *
 * Every step, task and brief is rendered in the DOM at all times, so the resting
 * state (no JavaScript, reduced motion, or paused) is complete and readable.
 * Autoplay stops when the stage leaves the viewport, when the tab is hidden, when
 * the visitor selects a step, and whenever the system asks for reduced motion.
 */

export type StageState = 'preparing' | 'example';
export type StageTask = {
  id: string;
  title: string;
  status: string;
  revision: number;
  acceptance: string[];
  href: string;
  briefHref: string;
};
export type StageOption = { label: string; estimate: string | null };
export type StagePoll = { title: string; status: string; href: string; options: StageOption[] };
export type StageStory = { heading: string | null; text: string };
export type StageCampaign = {
  slug: string;
  name: string;
  tagline: string;
  owner: string | null;
  state: StageState;
  href: string;
  tasksHref: string;
  story: StageStory[];
  poll: StagePoll | null;
  tasks: StageTask[];
  plannedTasks: number;
  /** Polls in DISCUSSION or VOTING: planning that supporters can still influence. */
  planningPolls: number;
  members: number;
};

export type StageMode = 'task' | 'pledge';
type Step = { key: string; title: string; sub: string; body: ReactNode };

const STEP_MS = 4200;
const STEP_COUNT = 3;
const NAV_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'Home', 'End']);

function cx(...parts: Array<string | undefined>): string {
  return parts.filter((part): part is string => Boolean(part)).join(' ');
}

/** The one status label for a set of featured projects. */
export function StateTag({ state }: { state: StageState }) {
  return state === 'preparing' ? <Tag tone="warning">In preparation</Tag> : <Tag tone="muted">Example</Tag>;
}

/**
 * The short meaning of that label, used beside the project name. It has to be
 * true for a plan at any stage, with or without a public repository, so it says
 * what works now and what is upcoming; the repository and license prerequisite
 * is explained once, under How it works. Nothing per project is read here.
 */
export function stateSentence(state: StageState): string {
  return state === 'preparing'
    ? 'Crowdfunding opens once its public GitHub repository and open-source license are in place.'
    : 'Seed example. Not a real project.';
}

export function LandingCampaignStage({ campaigns }: { campaigns: StageCampaign[] }) {
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<StageMode>('task');
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [onStage, setOnStage] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();

  // System motion preference: read after mount so server and client markup agree.
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      setReduced(media.matches);
      if (media.matches) setPlaying(false);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  // Offscreen or hidden tab: the walkthrough waits.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let inView = true;
    let visible = document.visibilityState === 'visible';
    const update = () => setOnStage(inView && visible);
    const onVisibility = () => {
      visible = document.visibilityState === 'visible';
      update();
    };
    document.addEventListener('visibilitychange', onVisibility);
    let observer: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          update();
        },
        { threshold: 0.2 },
      );
      observer.observe(root);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, []);

  const running = playing && onStage && !reduced;

  // Advance one step at a time; restarting on `step` keeps a full interval after a manual choice.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setStep((current) => (current + 1) % STEP_COUNT), STEP_MS);
    return () => window.clearInterval(timer);
  }, [running, step, index, mode]);

  // A selection outside the list (a shorter list after a re-render) falls back to the first project.
  const current = campaigns[index] ?? campaigns[0];
  if (!current) return null;

  const selectCampaign = (next: number) => {
    setIndex(next);
    setStep(0);
  };
  const selectMode = (next: StageMode) => {
    setMode(next);
    setStep(0);
  };
  const chooseStep = (next: number) => {
    setStep(next);
    setPlaying(false);
  };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!NAV_KEYS.has(event.key)) return;
    event.preventDefault();
    const count = campaigns.length;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % count
        : event.key === 'ArrowLeft'
          ? (index - 1 + count) % count
          : event.key === 'Home'
            ? 0
            : count - 1;
    selectCampaign(next);
    tabRefs.current[next]?.focus();
  };

  const panelId = `${baseId}-panel`;
  const footer = (
    <>
      <div className={styles.modeSwitch} role="group" aria-label="Contribution path">
        <button type="button" className={styles.modeBtn} aria-pressed={mode === 'task'} onClick={() => selectMode('task')}>
          Choose a task
        </button>
        <button
          type="button"
          className={styles.modeBtn}
          aria-pressed={mode === 'pledge'}
          onClick={() => selectMode('pledge')}
        >
          Pledge capacity
          <Tag tone="info">Upcoming</Tag>
        </button>
      </div>
      {reduced ? null : (
        <button
          type="button"
          className="td-btn td-btn-sm"
          onClick={() => setPlaying((value) => !value)}
          aria-label={running ? 'Pause the walkthrough' : 'Play the walkthrough'}
        >
          {running ? 'Pause' : 'Play'}
        </button>
      )}
    </>
  );

  return (
    <div ref={rootRef} className={styles.stage} data-mode={mode}>
      <div className={styles.stageTabs}>
        {/* The one state label for the whole set sits beside the tabs, outside the tablist. */}
        <span className={styles.stageTabsNote}>
          <StateTag state={current.state} />
        </span>
        <div
          className={styles.stageTabList}
          role="tablist"
          aria-label={current.state === 'preparing' ? 'Projects in preparation' : 'Example projects'}
          onKeyDown={onTabKey}
        >
          {campaigns.map((campaign, i) => (
            <button
              key={campaign.slug}
              ref={(element) => {
                tabRefs.current[i] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${i}`}
              aria-selected={campaign.slug === current.slug}
              aria-controls={panelId}
              tabIndex={campaign.slug === current.slug ? 0 : -1}
              className={styles.stageTab}
              onClick={() => selectCampaign(i)}
            >
              <span className={styles.stageTabDot} aria-hidden="true" />
              <span className={styles.stageTabName}>{campaign.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Keyed by slug: a project switch remounts the panel, so no link can outlive its project. */}
      <div
        key={current.slug}
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${Math.max(0, campaigns.indexOf(current))}`}
        className={styles.stageBody}
        data-project={current.slug}
      >
        <StageBody campaign={current} mode={mode} step={step} running={running} onChooseStep={chooseStep} footer={footer} />
      </div>
    </div>
  );
}

/**
 * Everything inside the tab panel, as a function of the selected campaign and
 * the walkthrough state. Exported so it can be rendered on its own and checked:
 * every href it produces belongs to `campaign`.
 */
export function StageBody({
  campaign,
  mode,
  step,
  running,
  onChooseStep,
  footer,
}: {
  campaign: StageCampaign;
  mode: StageMode;
  step: number;
  running: boolean;
  onChooseStep: (step: number) => void;
  footer: ReactNode;
}) {
  const steps = buildSteps(campaign, mode);
  return (
    <>
      <ProjectContext campaign={campaign} />

      {/* Labelled region instead of a visible title: the step names carry the meaning and the first task stays high. */}
      <section className={styles.howPane} aria-label="How a supporter helps">
        <ol className={styles.steps}>
          {steps.map((item, i) => (
            <li
              key={item.key}
              className={styles.step}
              data-active={i === step ? 'true' : undefined}
              data-done={i < step ? 'true' : undefined}
            >
              <button
                type="button"
                className={styles.stepHead}
                aria-current={i === step ? 'step' : undefined}
                onClick={() => onChooseStep(i)}
              >
                <span className={styles.stepNum} aria-hidden="true">
                  {i < step ? <Icon name="check" size={11} /> : i + 1}
                </span>
                <span className={styles.stepTitle}>{item.title}</span>
                <span className={styles.stepBar} aria-hidden="true">
                  {running && i === step ? (
                    <span key={`${campaign.slug}-${mode}-${step}`} className={styles.stepBarFill} />
                  ) : null}
                </span>
              </button>
              <div className={styles.stepBody}>
                <p className={styles.stepSub}>{item.sub}</p>
                {item.body}
              </div>
            </li>
          ))}
        </ol>

        <div className={styles.howFoot}>
          {footer}
          <p className={styles.howNote}>
            Walkthrough on this project’s saved tasks.{' '}
            <Link href="/guide" className={styles.stepLink}>
              How contributions work
              <Icon name="arrow-right" size={12} />
            </Link>
          </p>
        </div>
      </section>

      <StoryPane campaign={campaign} />
    </>
  );
}

/**
 * Compact identity first: state, name, owner and the saved tagline, with the one
 * sentence that says what the state means. This is the first thing in the panel
 * at every width, so a visitor knows which project the tasks below belong to.
 */
function ProjectContext({ campaign }: { campaign: StageCampaign }) {
  return (
    <div className={styles.context}>
      <div className={styles.contextMain}>
        <h3 className={styles.contextName}>
          <StateTag state={campaign.state} />
          <Link href={campaign.href} className={styles.storyLink}>
            {campaign.name}
          </Link>
          {campaign.owner ? <span className={styles.contextBy}>by {campaign.owner}</span> : null}
        </h3>
        {campaign.tagline ? <p className={styles.contextTagline}>{campaign.tagline}</p> : null}
      </div>
      <p className={styles.contextState}>{stateSentence(campaign.state)}</p>
    </div>
  );
}

/**
 * The extended story: concept art, saved description, next decision and counts.
 * Story paragraphs are saved Markdown, so their inline links, code and emphasis
 * render through the same inline pass the project page uses; the paragraph
 * itself stays one `<p>`. Plain prose keeps its three-line clamp; the
 * stylesheet shows a paragraph whole whenever it contains an anchor, so a link
 * is visible at every width and never an invisible tab stop.
 */
function StoryPane({ campaign }: { campaign: StageCampaign }) {
  return (
    <div className={styles.storyPane}>
      <CampaignArt
        campaign={{
          slug: campaign.slug,
          name: campaign.name,
          tagline: campaign.tagline,
          tasks: campaign.tasks.map((task) => ({ id: task.id, title: task.title, status: task.status })),
          pollTitle: campaign.poll?.title ?? null,
        }}
        variant="stage"
      />
      {campaign.story.map((block, i) => (
        <div key={i} className={styles.storyBlock}>
          <p className={styles.storyLabel}>{block.heading ?? (i === 0 ? 'About this plan' : 'More')}</p>
          <p className={styles.storyText}>
            <InlineMarkdown text={block.text} />
          </p>
        </div>
      ))}
      <div className={styles.storyBlock}>
        <p className={styles.storyLabel}>Next decision</p>
        {campaign.poll ? (
          <>
            <p className={styles.storyText}>
              <Link href={campaign.poll.href} className={styles.storyInline}>
                {campaign.poll.title}
              </Link>
            </p>
            {campaign.poll.options.some((option) => option.estimate) ? (
              <ul className={styles.storyOptions}>
                {campaign.poll.options.slice(0, 3).map((option, i) => (
                  <li key={`${i}-${option.label}`}>
                    <span>{option.label}</span>
                    {option.estimate ? <span className={styles.storyEstimate}>{option.estimate}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className={styles.storyText}>No planning poll yet.</p>
        )}
      </div>
      <p className={styles.storyFacts}>
        {plural(campaign.plannedTasks, 'planned task')} · {plural(campaign.planningPolls, 'planning poll')} ·{' '}
        {plural(campaign.members, 'member')}
      </p>
      <div className={styles.storyActions}>
        <Link href={campaign.href} className="td-btn td-btn-sm">
          View the plan
          <Icon name="arrow-right" size={14} />
        </Link>
        <Link href={campaign.tasksHref} className="td-btn td-btn-ghost td-btn-sm">
          All tasks
        </Link>
      </div>
    </div>
  );
}

function buildSteps(campaign: StageCampaign, mode: StageMode): Step[] {
  const chosen = campaign.tasks[0] ?? null;
  const review: Step = {
    key: 'review',
    title: 'Deliver through GitHub for review',
    sub: 'A pull request on the project’s public repository. The maintainer accepts or returns it.',
    body: (
      <div className={styles.review}>
        <div className={styles.reviewRow}>
          <Icon name="pull" size={14} />
          <span className={styles.reviewName}>Pull request in the public repository</span>
        </div>
        <div className={styles.reviewChips} aria-label="Review states, preview">
          <span className={styles.chip}>Opened</span>
          <span className={styles.chip}>Maintainer review</span>
          <span className={cx(styles.chip, styles.chipOk)}>Accepted or returned</span>
        </div>
      </div>
    ),
  };

  if (mode === 'pledge') {
    return [
      {
        key: 'limit',
        title: 'Set a capacity limit',
        sub: 'Backed by your own subscription or API. It caps the work a maintainer may assign.',
        body: (
          <div className={styles.allowance}>
            <p className={styles.allowanceAmount}>
              $10,000 <small>API-equivalent capacity, for example</small>
            </p>
            <p className={styles.allowanceNote}>Pledging opens with crowdfunding.</p>
          </div>
        ),
      },
      {
        key: 'assign',
        title: 'The maintainer assigns eligible tasks',
        sub: 'From the planned tasks, within your limit.',
        body: (
          <>
            <TaskRows campaign={campaign} chosen={null} />
            <div className={styles.meter} aria-hidden="true">
              <span className={styles.meterFill} />
            </div>
            <p className={styles.meterNote}>Illustrative allocation.</p>
          </>
        ),
      },
      review,
    ];
  }

  return [
    {
      key: 'pick',
      title: 'Pick a planned task',
      sub: 'Each task states what done means.',
      body: <TaskRows campaign={campaign} chosen={chosen} />,
    },
    {
      key: 'brief',
      title: 'Read its saved brief',
      sub: 'A Markdown file with the task, its revision and acceptance criteria. Hand it to your agent.',
      body: chosen ? (
        <div className={styles.brief}>
          <p className={cx(styles.briefLine, styles.briefBar)}>
            <Icon name="list" size={12} />
            <span>Task brief · Markdown</span>
            <span className={styles.briefMeta}>rev {chosen.revision}</span>
          </p>
          <p className={cx(styles.briefLine, styles.briefTitle)}>{chosen.title}</p>
          <p className={styles.briefLine}>
            <span className={styles.briefKey}>Project</span>
            {campaign.name}
          </p>
          <p className={styles.briefLine}>
            <span className={styles.briefKey}>Acceptance</span>
            {chosen.acceptance.length > 0 ? plural(chosen.acceptance.length, 'criterion', 'criteria') : 'None recorded yet'}
          </p>
          {chosen.acceptance.slice(0, 3).map((criterion, i) => (
            <p key={i} className={cx(styles.briefLine, styles.briefCriterion)}>
              {criterion}
            </p>
          ))}
          <p className={styles.briefLine}>
            {/* Plain anchor, like the task page: the browser owns the Markdown attachment. */}
            <a href={chosen.briefHref} className={styles.stepLink}>
              Download the saved brief (Markdown)
              <Icon name="arrow-right" size={12} />
            </a>
          </p>
        </div>
      ) : (
        <p className={styles.stepEmpty}>A brief appears here once the project saves a task.</p>
      ),
    },
    review,
  ];
}

/** The project's saved planned tasks. `chosen` marks the one the walkthrough follows. */
function TaskRows({ campaign, chosen }: { campaign: StageCampaign; chosen: StageTask | null }) {
  const rows = campaign.tasks.slice(0, 3);
  if (rows.length === 0) {
    return (
      <p className={styles.stepEmpty}>
        No tasks saved yet.{' '}
        <Link href={campaign.tasksHref} className={styles.stepLink}>
          See the task list
        </Link>
      </p>
    );
  }
  return (
    <>
      <ul className={styles.taskRows}>
        {rows.map((task) => {
          const followed = chosen !== null && task.id === chosen.id;
          return (
            <li key={task.id} className={styles.taskRow} data-picked={followed ? 'true' : undefined}>
              <span className={styles.taskMark} aria-hidden="true">
                {followed ? <Icon name="check" size={11} /> : <StatusDot kind="task" status={task.status} />}
              </span>
              <Link href={task.href} className={styles.taskTitle}>
                {task.title}
              </Link>
              <span className={styles.taskMeta}>
                {followed ? 'shown below · ' : ''}rev {task.revision}
                {task.acceptance.length > 0 ? ` · ${plural(task.acceptance.length, 'criterion', 'criteria')}` : ''}
              </span>
            </li>
          );
        })}
      </ul>
      {campaign.plannedTasks > rows.length ? (
        <Link href={campaign.tasksHref} className={styles.stepLink}>
          All {campaign.plannedTasks} planned tasks
          <Icon name="arrow-right" size={12} />
        </Link>
      ) : null}
    </>
  );
}
