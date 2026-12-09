import Link from 'next/link';
import { roadmapPlanFragment } from '../../lib/published-task-plan-page';
import type { CurrentPublishedTaskState, ProjectRoadmap, ProjectRoadmapQuarterStatus, PublishedTaskPlanHeader } from '@multiplayer/server';
import { StatusTag } from './Tag';
import { waveDateRange } from './wave-dates';

/** One published plan's quests, as plain lines grouped by wave. */
export interface HumanRoadmapPlan {
  header: PublishedTaskPlanHeader;
  /** The plan's first task page, in roadmap order; empty when the page shown below is a later one. */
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
    <ul className="list-disc space-y-1 pl-5">
      {goals.map((goal, index) => (
        <li key={index}>{goal}</li>
      ))}
    </ul>
  );
}

/**
 * The roadmap a person reads first: vision, long-term horizons, quarters, then the published
 * waves with one line per quest. Everything here is saved project content; nothing is inferred.
 */
export function HumanRoadmap({
  roadmap,
  plans,
  projectSlug,
  plansHref = `/projects/${projectSlug}/roadmap?plans=1`,
}: {
  roadmap: ProjectRoadmap | null;
  plans: HumanRoadmapPlan[];
  projectSlug: string;
  /** Where the full technical plan list opens, without a fragment; each plan's link adds its own. */
  plansHref?: string;
}) {
  const groups = plans.map(({ header, quests }) => {
    const waves = header.waves.map((wave) => ({
      key: `${header.id}:${wave.id}`,
      name: wave.name,
      dates: waveDateRange(wave),
      done: wave.progress.done,
      total: wave.progress.total,
      quests: quests.filter((quest) => quest.waveId === wave.id),
    }));
    const loose = quests.filter((quest) => quest.waveId === null || !header.waves.some((wave) => wave.id === quest.waveId));
    if (loose.length || header.unassignedProgress.total > 0)
      waves.push({
        key: `${header.id}:unassigned`,
        name: header.waves.length ? 'More quests' : header.title,
        dates: null,
        done: header.unassignedProgress.done,
        total: header.unassignedProgress.total,
        quests: loose,
      });
    // Frozen count: cancelled quests stay in the plan, so compare against taskCount, not progress.
    return { key: header.id, waves, hidden: Math.max(0, header.taskCount - quests.length) };
  });
  return (
    <div className="space-y-8">
      {roadmap ? (
        <>
          <section aria-labelledby="roadmap-vision" className="space-y-2">
            <h2 id="roadmap-vision" className="text-lg font-medium">
              Vision
            </h2>
            <p className="max-w-prose whitespace-pre-line">{roadmap.vision}</p>
          </section>
          {roadmap.horizons.length ? (
            <section aria-labelledby="roadmap-horizons" className="space-y-3">
              <h2 id="roadmap-horizons" className="text-lg font-medium">
                Long-term goals
              </h2>
              <ol className="grid gap-4 sm:grid-cols-2">
                {roadmap.horizons.map((horizon, index) => (
                  <li key={index} className="min-w-0 space-y-2 rounded border border-[var(--border-subtle)] p-4">
                    <h3 className="font-medium">{horizon.label}</h3>
                    <p>{horizon.summary}</p>
                    <Goals goals={horizon.goals} />
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          {roadmap.quarters.length ? (
            <section aria-labelledby="roadmap-quarters" className="space-y-3">
              <h2 id="roadmap-quarters" className="text-lg font-medium">
                Quarter by quarter
              </h2>
              <ol className="space-y-4">
                {roadmap.quarters.map((quarter, index) => (
                  <li key={index} className="min-w-0 space-y-1 border-l-2 border-[var(--border-subtle)] pl-4">
                    <h3 className="font-medium">
                      {quarter.label} <span className="td-muted text-sm">· {STATUS_LABEL[quarter.status]}</span>
                    </h3>
                    <p className="font-medium">{quarter.theme}</p>
                    {quarter.summary ? <p>{quarter.summary}</p> : null}
                    <Goals goals={quarter.goals} />
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </>
      ) : (
        <p className="td-notice">This project has not published its long-term roadmap yet.</p>
      )}
      <section aria-labelledby="roadmap-waves" className="space-y-3">
        <h2 id="roadmap-waves" className="text-lg font-medium">
          Next waves
        </h2>
        {groups.some((group) => group.waves.length || group.hidden) ? (
          <ol className="space-y-5">
            {groups.flatMap((group) => [
              ...group.waves.map((wave) => (
              <li key={wave.key} className="min-w-0 space-y-2">
                <h3 className="font-medium break-words">
                  {wave.name}{' '}
                  <span className="td-muted text-sm">
                    {wave.dates ? `· ${wave.dates} ` : null}· {wave.done} of {wave.total} done
                  </span>
                </h3>
                <ul className="space-y-1">
                  {wave.quests.map((quest) => (
                    <li key={quest.taskId} className="min-w-0 break-words">
                      {quest.status ? (
                        <>
                          <StatusTag kind="task" status={quest.status} />{' '}
                        </>
                      ) : null}
                      <Link className="td-link" href={`/p/${projectSlug}/tasks/${quest.taskId}`} prefetch={false}>
                        <InlineCode text={quest.editedTitle ?? quest.title} />
                      </Link>
                      {quest.editedTitle != null ? <span className="td-muted"> — Edited after review</span> : null}
                      {quest.movedTo ? (
                        <span className="td-muted">
                          {' '}— Moved to{' '}
                          <Link className="td-link" href={quest.movedTo.href} prefetch={false}>
                            <InlineCode text={quest.movedTo.title} />
                          </Link>
                        </span>
                      ) : null}
                      {quest.editedTitle == null && !quest.movedTo && quest.goal ? (
                        <span className="td-muted"> — <InlineCode text={questLine(quest.goal)} /></span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
              )),
              ...(group.hidden
                ? [
                    <li key={`${group.key}:hidden`} className="td-muted text-sm">
                      {group.hidden} more {group.hidden === 1 ? 'quest is' : 'quests are'} in the{' '}
                      <Link className="td-link" href={`${plansHref}#${roadmapPlanFragment(group.key)}`} prefetch={false}>
                        full plan
                      </Link>
                      .
                    </li>,
                  ]
                : []),
            ])}
          </ol>
        ) : (
          <p className="td-notice">No quests have been published yet.</p>
        )}
      </section>
    </div>
  );
}
