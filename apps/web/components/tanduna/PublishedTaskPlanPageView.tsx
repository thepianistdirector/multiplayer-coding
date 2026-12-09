'use client';

/*
 * This file is a client boundary on purpose. Do not remove the directive.
 *
 * Like `TaskPublicationPlanView`, it renders the whole frozen plan subtree
 * synchronously from plain props inside one client module, which is the
 * hydration mitigation the paired streaming tests established. The props are
 * the page display DTO built by `lib/published-task-plan-page.ts` on the
 * server; this module never receives the backend page or a publication.
 *
 * The task and review renderers are shared with the full view, so a plan of at
 * most one page prints exactly what the full view printed. A larger plan shows
 * one page of full task records, its absolute range, and plain links.
 *
 * Progress is display-only data the server projection adds: counts for the
 * whole plan, for every saved wave and for unassigned tasks, plus each listed
 * task's current execution status. The wave overview covers all saved waves,
 * not only those with a task on this page; it links nowhere and fetches
 * nothing, so it never implies this page holds every task of a larger plan.
 */
import { useId } from 'react';
import Link from 'next/link';
import {
  publishedPlanPageGroups,
  publishedPlanPageIsPaged,
  publishedPlanPageTitle,
  type PublishedPlanPageDisplay,
} from '../../lib/published-task-plan-page';
import { ProjectProgress, WaveProgress, type ProgressCounts, type ProgressSummary } from './ProjectProgress';
import { approvedAs, FrozenReviewText, FrozenTaskDetails, type FrozenPlanning } from './TaskPublicationPlanView';

/** Waves with current scope count; a wave is done only with tasks, all of them DONE. */
function waveTotals(waves: readonly { progress: ProgressCounts }[]): ProgressSummary['waves'] {
  const counted = waves.filter((wave) => wave.progress.total > 0);
  return { total: counted.length, done: counted.filter((wave) => wave.progress.done === wave.progress.total).length };
}

export function PublishedTaskPlanPageView({
  plan,
  optionLabel,
  projectSlug,
  nextHref,
  firstHref,
}: {
  plan: PublishedPlanPageDisplay;
  optionLabel: string;
  projectSlug?: string;
  nextHref: string | null;
  firstHref: string | null;
}) {
  const planId = useId();
  const snapshot = plan.snapshot;
  const planning: Map<string, FrozenPlanning> | null =
    snapshot.schemaVersion === 3
      ? new Map(
          snapshot.tasks.map(({ task }): [string, FrozenPlanning] => [
            task.taskId,
            { requirements: task.planningRequirements, evidence: task.planningSourceEvidence },
          ]),
        )
      : null;
  const groups = publishedPlanPageGroups(snapshot);
  const title = (id: string) => publishedPlanPageTitle(plan, id);
  const paged = publishedPlanPageIsPaged(plan);
  // Exact per-task lookup. An entry with null is a task outside the current published
  // scope; a task the projection did not list gets no label at all, never DONE.
  const currentStatus = new Map(plan.currentTasks.map((item): [string, string | null] => [item.taskId, item.status]));
  const statusOf = (taskId: string): { currentStatus: string | null } | Record<string, never> =>
    currentStatus.has(taskId) ? { currentStatus: currentStatus.get(taskId) ?? null } : {};
  const editedTitle = new Map(plan.currentTasks.map((item): [string, string | null] => [item.taskId, item.editedTitle]));
  const movedTo = new Map(plan.currentTasks.map((item) => [item.taskId, item.movedTo] as const));
  // One publication has no original plan of its own: the original plan is the
  // project-wide count the admin confirmed, shown in the roadmap's project summary.
  // This summary is current-scope only.
  const summary: ProgressSummary = {
    progress: plan.progress,
    waves: waveTotals(plan.waveProgress),
    originalTaskCount: null,
  };
  const unassigned = plan.unassignedProgress;
  const showUnassigned = unassigned.total > 0 || unassigned.cancelled > 0;
  return <section className="td-group min-w-0 space-y-4 break-words" aria-labelledby={`${planId}-title`}>
    <div className="td-group-head"><h2 id={`${planId}-title`}>Quests in this plan</h2><span className="td-group-count">{plan.taskCount}</span></div>
    <p className="text-sm">Quest instructions are kept exactly as reviewed{approvedAs(optionLabel)}, in roadmap order.</p>

    <div className="rounded-lg border border-[var(--border-subtle)] px-4 py-3">
      <ProjectProgress summary={summary} compact heading="Plan progress" />
    </div>

    {plan.waveProgress.length > 0 || showUnassigned ? (
      <section className="min-w-0 space-y-3" aria-labelledby={`${planId}-waves`}>
        <h3 id={`${planId}-waves`} className="font-medium">
          Waves <span className="td-group-count">{plan.waveProgress.length}</span>
        </h3>
        <p className="td-more !mt-0">Current quest counts per wave. Cancelled quests are not counted.</p>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr))]">
          {plan.waveProgress.map((wave, index) => (
            <WaveProgress key={wave.id} ordinal={index + 1} name={wave.name} dates={wave.dates} counts={wave.progress} />
          ))}
          {showUnassigned ? <WaveProgress name="Unassigned" counts={unassigned} note="Quests saved without a wave." /> : null}
        </div>
      </section>
    ) : null}

    {paged ? <p className="text-sm">{plan.page.first}–{plan.page.last} / {plan.taskCount}</p> : null}
    <FrozenReviewText review={plan.review} titleOf={title} />
    {groups.map(group => <section key={group.id} className="min-w-0 space-y-3"><h3 className="font-medium break-words">{group.label}</h3>{group.tasks.map(({ position, task }) => (
      <FrozenTaskDetails
        key={task.taskId}
        ordinal={position}
        task={task}
        dependsOn={task.dependsOnTaskIds.map(title)}
        briefHref={projectSlug ? `/projects/${projectSlug}/tasks/${task.taskId}` : null}
        planning={planning?.get(task.taskId) ?? null}
        {...statusOf(task.taskId)}
        editedTitle={editedTitle.get(task.taskId) ?? null}
        movedTo={(() => { const moved = movedTo.get(task.taskId); return moved && projectSlug ? { title: moved.title, href: `/p/${projectSlug}/proposals/${moved.proposalId}` } : null; })()}
      />
    ))}</section>)}
    {nextHref || firstHref ? (
      <nav aria-label="Quest pages" className="flex flex-wrap gap-3">
        {firstHref ? <Link className="td-btn td-btn-sm" href={firstHref} prefetch={false}>First</Link> : null}
        {nextHref ? <Link className="td-btn td-btn-sm" href={nextHref} prefetch={false}>Next</Link> : null}
      </nav>
    ) : null}
    <details className="text-sm"><summary className="cursor-pointer">Plan record</summary><p className="mt-2">This hash identifies the exact quest set that was reviewed:</p><code className="block break-all text-[12px]">{plan.snapshotHash}</code></details>
  </section>;
}
