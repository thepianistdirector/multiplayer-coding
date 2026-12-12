import Link from 'next/link';
import type { CurrentPublishedTaskState, ProjectRoadmap, ProjectRoadmapQuarterStatus, PublishedTaskPlanHeader } from '@multiplayer/server';
import { listedQuestStatus } from '../../lib/task-work-status';
import { StatusTag } from './Tag';
import { isOpenTask, plural } from './labels';
import { waveDateRange } from './wave-dates';
import styles from './HumanRoadmap.module.css';

/** One published plan's quests, as plain lines grouped by wave. */
export interface HumanRoadmapPlan {
  header: Pick<PublishedTaskPlanHeader, 'id' | 'title' | 'waves' | 'unassignedProgress' | 'taskCount'> & Partial<PublishedTaskPlanHeader>;
  /** The plan's first quests, in roadmap order. */
  /** title and goal are the reviewed text; editedTitle is the current title of a quest edited after review,
   * movedTo the newer plan a superseded quest moved to. */
  /** status is the quest's live status, shown with the quest page's tag; null or absent shows no mark. */
  quests: {
    taskId: string;
    waveId: string | null;
    title: string;
    goal: string;
    editedTitle?: string | null;
    movedTo?: { title: string; href: string } | null;
    status?: CurrentPublishedTaskState['status'];
  }[];
}

const STATUS_LABEL: Record<ProjectRoadmapQuarterStatus, string> = {
  done: 'Done',
  now: 'Now',
  next: 'Next',
  later: 'Later',
};

/**
 * The first sentence of a goal, kept to one readable line: a long sentence ends at a word
 * boundary, never inside a `code` span, with an ellipsis.
 */
export function questLine(goal: string): string {
  const flat = goal.replace(/\s+/g, ' ').trim();
  let end = flat.length;
  let inCode = false;
  for (let i = 0; i < flat.length; i++) {
    if (flat[i] === '`') inCode = !inCode;
    else if (!inCode && /[.!?]/.test(flat[i]!) && (i + 1 === flat.length || flat[i + 1] === ' ')) {
      end = i + 1;
      break;
    }
  }
  const sentence = flat.slice(0, end);
  const chars = [...sentence];
  if (chars.length <= 200) return sentence;
  let cut = chars.slice(0, 199).join('');
  if ((cut.match(/`/g) ?? []).length % 2) {
    const open = cut.lastIndexOf('`');
    if (cut.slice(0, open).trim()) cut = cut.slice(0, open);
    else {
      // The line opens with one long code span: keep it whole.
      const close = sentence.indexOf('`', open + 1);
      cut = close < 0 ? cut : sentence.slice(0, close + 1);
      return cut.length < sentence.length ? `${cut}…` : cut;
    }
  } else if (chars[199] !== ' ') {
    // Last space outside code spans, so a cut never lands inside one.
    let space = -1;
    let code = false;
    for (let i = 0; i < cut.length; i++) {
      if (cut[i] === '`') code = !code;
      else if (cut[i] === ' ' && !code) space = i;
    }
    if (space > 0) cut = cut.slice(0, space);
  }
  return `${cut.trimEnd().replace(/[\s,;:(—-]+$/u, '') || cut}…`;
}

/** Saved roadmap text with `backtick` spans shown as code instead of literal backticks. */
export function InlineCode({ text }: { text: string }) {
  const parts = text.split(/`([^`]+)`/g);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 ? (
          <code key={index} className="font-mono text-[0.9em]">
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function Goals({ goals }: { goals: string[] }) {
  if (!goals.length) return null;
  return (
    <ul className={styles.goals}>
      {goals.map((goal, index) => (
        <li key={index}>{goal}</li>
      ))}
    </ul>
  );
}

type RoadmapQuest = HumanRoadmapPlan['quests'][number];

/** A saved READY status alone says nothing about current prerequisites. */
function waveView(quest: RoadmapQuest, available: ReadonlySet<string>) {
  if (!quest.status || quest.movedTo || !isOpenTask(quest.status)) return 'all';
  return (quest.status === 'READY' || quest.status === 'BACKLOG') && available.has(quest.taskId) ? 'ready' : 'open';
}

function WaveFilters({ open, ready, all }: { open: number; ready: number; all: number }) {
  if (!open || (open === all && (!ready || ready === open))) return null;
  const views = [
    { name: 'Open', count: open },
    ...(ready ? [{ name: 'Ready', count: ready }] : []),
    ...(all !== open ? [{ name: 'All', count: all }] : []),
  ];
  return (
    <fieldset className={styles.filters} aria-label="Filter quests in waves">
      {views.map(({ name, count }) => (
        <label key={name}>
          <input type="radio" name="wave-view" value={name.toLowerCase()} defaultChecked={name === 'Open'}
            aria-label={`${name}, ${plural(count, 'quest')}`} aria-controls="wave-quests" />
          <span>{name} <b>{count}</b></span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * The roadmap on the project page: vision, long-term horizons, quarters, then the published
 * waves with one line per quest. Everything here is saved project content; nothing is inferred,
 * and a part the project has not saved is left out.
 */
export function HumanRoadmap({
  roadmap,
  plans,
  projectSlug,
  available,
}: {
  roadmap: ProjectRoadmap | null;
  plans: HumanRoadmapPlan[];
  projectSlug: string;
  /** Available quests from the viewer's complete project overview, independent of wave paging. */
  available: ReadonlySet<string>;
}) {
  const groups = plans.map(({ header, quests }) => {
    const entries = quests.map((quest) => ({ ...quest, view: waveView(quest, available) }));
    const waves = header.waves.map((wave) => ({
      key: `${header.id}:${wave.id}`,
      name: wave.name,
      dates: waveDateRange(wave),
      done: wave.progress.done,
      total: wave.progress.total,
      quests: entries.filter((quest) => quest.waveId === wave.id),
    }));
    const loose = entries.filter((quest) => quest.waveId === null || !header.waves.some((wave) => wave.id === quest.waveId));
    if (loose.length || header.unassignedProgress.total > 0)
      waves.push({
        key: `${header.id}:unassigned`,
        name: header.waves.length ? 'More quests' : header.title,
        dates: null,
        done: header.unassignedProgress.done,
        total: header.unassignedProgress.total,
        quests: loose,
      });
    const counted = waves.map((wave) => ({
      ...wave,
      open: wave.quests.filter((q) => q.view !== 'all').length,
      ready: wave.quests.filter((q) => q.view === 'ready').length,
    }));
    const initial = counted.find((wave) => wave.ready) ?? counted.find((wave) => wave.open);
    // Frozen count: cancelled quests stay in the plan, so compare against taskCount, not progress.
    return { key: header.id, waves: counted, initial: initial?.key, hidden: Math.max(0, header.taskCount - quests.length) };
  });
  const loaded = groups.flatMap((group) => group.waves);
  const all = loaded.reduce((n, wave) => n + wave.quests.length, 0);
  const open = loaded.reduce((n, wave) => n + wave.open, 0);
  const ready = loaded.reduce((n, wave) => n + wave.ready, 0);
  const partial = groups.some((group) => group.hidden > 0);
  // A wholly historical roadmap remains usable. Older snapshots can lack live state.
  const fallback = open ? undefined : loaded.find((w) => w.done < w.total && w.quests.length) ?? loaded.find((w) => w.quests.length);
  const history = all > 0 && !open && !partial && loaded.every((w) => w.quests.every((q) => q.status || q.movedTo));
  const hasWaves = groups.some((group) => group.waves.length || group.hidden);
  if (!roadmap && !hasWaves) return null;
  return (
    <div className={styles.root}>
      {roadmap ? (
        <>
          <section aria-labelledby="roadmap-vision" className={styles.section}>
            <h2 id="roadmap-vision" className={styles.sectionTitle}>
              Vision
            </h2>
            <p className={styles.vision}>{roadmap.vision}</p>
          </section>
          {roadmap.horizons.length ? (
            <section aria-labelledby="roadmap-horizons" className={styles.section}>
              <h2 id="roadmap-horizons" className={styles.sectionTitle}>
                Long-term goals
              </h2>
              <ol className={styles.horizons}>
                {roadmap.horizons.map((horizon, index) => (
                  <li key={index} className={styles.horizon}>
                    <h3 className={styles.horizonLabel}>{horizon.label}</h3>
                    <p className={styles.horizonSummary}>{horizon.summary}</p>
                    <Goals goals={horizon.goals} />
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          {roadmap.quarters.length ? (
            <section aria-labelledby="roadmap-quarters" className={styles.section}>
              <h2 id="roadmap-quarters" className={styles.sectionTitle}>
                Quarter by quarter
              </h2>
              <ol className={styles.quarters}>
                {roadmap.quarters.map((quarter, index) => (
                  <li key={index} className={styles.quarter} data-status={quarter.status}>
                    <h3 className={styles.quarterLabel}>
                      {quarter.label} <span>· {STATUS_LABEL[quarter.status]}</span>
                    </h3>
                    <p className={styles.quarterTheme}>{quarter.theme}</p>
                    {quarter.summary ? <p className={styles.quarterSummary}>{quarter.summary}</p> : null}
                    <Goals goals={quarter.goals} />
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </>
      ) : null}
      {hasWaves ? (
        <section aria-labelledby="roadmap-waves" className={styles.section}>
          <h2 id="roadmap-waves" className={styles.sectionTitle}>
            {history ? 'Wave history' : 'Next waves'}
          </h2>
          <WaveFilters open={open} ready={ready} all={all} />
          {partial ? <p className={styles.partial}>Counts cover the quests shown here. Each wave’s progress covers its full scope.</p> : null}
          <ol id="wave-quests" className={styles.waves}>
            {groups.flatMap((group) => [
              ...group.waves.map((wave) => {
                const progress = wave.total
                  ? `${wave.done} of ${wave.total} done`
                  : wave.open ? 'Progress unavailable' : 'No current quests';
                const heading = (
                  <h3 className={styles.waveName}>
                    {wave.name}{' '}
                    <span>{wave.dates ? `· ${wave.dates} ` : null}· {progress}</span>
                    {wave.ready ? <span className={styles.ready}>{wave.ready} ready{group.hidden ? ' here' : ''}</span> : null}
                  </h3>
                );
                // Keep off-page summaries in the default view. They cannot offer a ready link here.
                if (!wave.quests.length) return <li key={wave.key} className={styles.wave} data-view="open">{heading}</li>;
                return (
                  <li key={wave.key} className={styles.wave} data-view={wave.ready ? 'ready' : wave.open ? 'open' : 'all'}>
                    <details open={wave.key === (group.initial ?? fallback?.key)}>
                      <summary>{heading}</summary>
                      <ul className={styles.quests}>
                        {wave.quests.map((quest) => (
                          <li key={quest.taskId} className={styles.quest} data-view={quest.view}>
                            {quest.status ? (
                              <>
                                <StatusTag kind="task" status={quest.movedTo ? 'MOVED' : listedQuestStatus(quest.status, available.has(quest.taskId))} />{' '}
                              </>
                            ) : null}
                            <Link className="td-link" href={`/projects/${projectSlug}/quests/${quest.taskId}`} prefetch={false}>
                              <InlineCode text={quest.editedTitle ?? quest.title} />
                            </Link>
                            {quest.editedTitle != null ? <span className="td-muted"> · Edited after review</span> : null}
                            {quest.movedTo ? (
                              <span className="td-muted">
                                {' '}· Moved to{' '}
                                <Link className="td-link" href={quest.movedTo.href} prefetch={false}>
                                  <InlineCode text={quest.movedTo.title} />
                                </Link>
                              </span>
                            ) : null}
                            {quest.editedTitle == null && !quest.movedTo && quest.goal ? (
                              <span className="td-muted"> · <InlineCode text={questLine(quest.goal)} /></span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                );
              }),
              ...(group.hidden
                ? [
                    <li key={`${group.key}:hidden`} className={styles.hidden}>
                      {group.hidden} more {group.hidden === 1 ? 'quest is' : 'quests are'} in the{' '}
                      <Link className="td-link" href={`/projects/${projectSlug}/quests`} prefetch={false}>
                        quest list
                      </Link>
                      .
                    </li>,
                  ]
                : []),
            ])}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
