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
 */
import { useId } from 'react';
import Link from 'next/link';
import {
  publishedPlanPageGroups,
  publishedPlanPageIsPaged,
  publishedPlanPageTitle,
  type PublishedPlanPageDisplay,
} from '../../lib/published-task-plan-page';
import { FrozenReviewText, FrozenTaskDetails, type FrozenPlanning } from './TaskPublicationPlanView';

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
  return <section className="td-group min-w-0 space-y-4 break-words" aria-labelledby={`${planId}-title`}>
    <div className="td-group-head"><h2 id={`${planId}-title`}>Frozen task plan</h2><span className="td-group-count">{plan.taskCount}</span></div>
    <p className="text-sm">These immutable instructions implement {optionLabel} ({plan.optionKey}), in the roadmap order below.</p>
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
      />
    ))}</section>)}
    {nextHref || firstHref ? (
      <nav aria-label="Task pages" className="flex flex-wrap gap-3">
        {firstHref ? <Link className="td-btn td-btn-sm" href={firstHref} prefetch={false}>First</Link> : null}
        {nextHref ? <Link className="td-btn td-btn-sm" href={nextHref} prefetch={false}>Next</Link> : null}
      </nav>
    ) : null}
    <details className="text-sm"><summary className="cursor-pointer">Frozen plan record</summary><p className="mt-2">This snapshot hash identifies the exact task set submitted for review:</p><code className="block break-all text-xs">{plan.snapshotHash}</code></details>
  </section>;
}
