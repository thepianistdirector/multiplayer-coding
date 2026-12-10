'use client';

/*
 * This file is a client boundary on purpose. Do not remove the directive.
 *
 * Rendering the whole frozen plan from plain props inside one client module
 * keeps the synchronous subtree together, which is the hydration mitigation
 * the paired streaming tests established. The props are the display DTO built
 * by `lib/task-plan-display.ts` on the server; this module never receives or
 * serializes the stored publication itself.
 */
import { useId } from 'react';
import Link from 'next/link';
import type { TaskPlanningRequirements, TaskPlanningSourceEvidence } from '@multiplayer/server';
import type { TaskPlanDisplay, TaskPlanDisplayFinding, TaskPlanDisplayTask } from '../../lib/task-plan-display';
import { PlainMarkdown } from './PlainMarkdown';
import { StatusTag, Tag } from './Tag';
import { ModelRequirementList } from './TaskModel';
import { TaskPlanningRequirementsView } from './TaskPlanningRequirementsView';
import { waveLabel } from '../../lib/wave-label';

function Values({ values }: { values: readonly string[] }) {
  return values.length ? <ol className="list-decimal space-y-1 pl-5">{values.map((value, index) => <li key={index} className="break-words">{value}</li>)}</ol> : <p className="td-muted">None saved.</p>;
}

type FrozenSnapshot = TaskPlanDisplay['request']['snapshot'];
/** One task of a frozen version 3 snapshot, with its planning requirements and source evidence. */
type FrozenV3Task = Extract<FrozenSnapshot, { schemaVersion: 3 }>['tasks'][number];
type PlanningChoice = NonNullable<TaskPlanningRequirements['models']>['allowed'][number];

/** ", approved as \u201cLabel\u201d" for a named poll option; nothing for a bare yes. */
export function approvedAs(optionLabel: string): string {
  const label = optionLabel.trim();
  return label && label.toLowerCase() !== 'yes' ? `, approved as \u201c${label}\u201d` : '';
}

export interface FrozenPlanning {
  requirements: TaskPlanningRequirements | null;
  evidence: TaskPlanningSourceEvidence | null;
}

/** The recorded review text as displayed; nothing about how the review ran. */
export interface FrozenReviewDisplay {
  summary: string;
  findings: TaskPlanDisplayFinding[];
  limitations: string[];
  selfReviewModel?: string | null;
}

/*
 * The two renderers below are shared with the bounded page view
 * (`PublishedTaskPlanPageView`). They print exactly what this full view printed
 * before the extraction, so a plan reads the same whether it arrived whole or
 * as one page of frozen items. Both callers are client modules, so the plan
 * subtree stays inside one synchronous client boundary.
 */

/** Review summary, findings labelled with frozen task titles, and limitations. */
export function FrozenReviewText({ review, titleOf }: { review: FrozenReviewDisplay | null; titleOf: (taskId: string) => string }) {
  return <>
    {review?.selfReviewModel ? <p className="text-sm">Self-review: the maintainer who submitted this plan ran this review with their own agent ({review.selfReviewModel}, as reported). Tanduna did not run or observe it.</p> : null}
    {review?.summary ? <p className="text-sm">Review summary: {review?.summary}</p> : null}
    {review?.findings?.length ? <div className="text-sm"><h3 className="font-medium">Review findings</h3><Values values={review?.findings.map((finding) => `${finding.severity === 'blocking' ? 'Required change' : 'Suggestion'}${finding.taskId ? ` · ${titleOf(finding.taskId)}` : ''}: ${finding.detail}`)} /></div> : null}
    {review?.limitations?.length ? <div className="text-sm"><h3 className="font-medium">Review limitations</h3><Values values={review?.limitations} /></div> : null}
  </>;
}

/**
 * One frozen task as an expandable record. `ordinal` is the task's absolute
 * one-based position in its publication; `dependsOn` are the frozen titles of
 * its prerequisites in their saved order; `briefHref` links the published brief
 * when the caller has a project slug and the plan is published. `currentStatus` is
 * the task's execution status in the current published scope: omitted shows no
 * label (existing callers), null is a task outside the current scope and reads
 * "Historical", a string is labelled with the ordinary task words. Nothing here
 * turns a missing status into DONE.
 */
export function FrozenTaskDetails({ ordinal, task, dependsOn, briefHref, planning, currentStatus, editedTitle = null, movedTo = null }: { ordinal: number; task: TaskPlanDisplayTask; dependsOn: readonly string[]; briefHref: string | null; planning: FrozenPlanning | null; currentStatus?: string | null; editedTitle?: string | null; movedTo?: { title: string; href: string } | null }) {
  return <details className="td-box min-w-0">
      <summary className="cursor-pointer break-words font-medium">
        {ordinal}. {task.fields.title}
        {currentStatus === undefined ? null : <span className="ml-2 inline-flex align-middle"><span className="sr-only">Current status: </span>{currentStatus === null ? <Tag tone="muted" dot={false}>Historical</Tag> : <StatusTag kind="task" status={currentStatus} />}</span>}
        {editedTitle !== null ? <span className="ml-2 inline-flex align-middle"><Tag tone="muted" dot={false}>Edited after review</Tag></span> : null}
        {movedTo ? <span className="ml-2 inline-flex align-middle"><Tag tone="muted" dot={false}>Moved</Tag></span> : null}
      </summary>
      <div className="mt-4 space-y-4 text-sm">
        {editedTitle !== null ? <p>Current title: <span className="break-words">{editedTitle}</span>. The text below is the reviewed version; the quest brief has the current one.</p> : null}
        {movedTo ? <p>Moved to <Link className="td-link break-words" href={movedTo.href}>{movedTo.title}</Link>. This quest is closed here; its reviewed text stays as history.</p> : null}
        {briefHref ? <p><Link className="td-link" href={briefHref}>Open quest brief</Link></p> : null}
        <p>Revision {task.revision}. Depends on: {dependsOn.length ? dependsOn.join(', ') : 'None'}.</p>
        <div><h3 className="mb-1 font-medium">Objective</h3>{task.fields.goal.trim() ? <PlainMarkdown source={task.fields.goal} /> : <p>None saved.</p>}</div>
        <div><h3 className="mb-1 font-medium">Work instructions</h3>{task.fields.body.trim() ? <PlainMarkdown source={task.fields.body} /> : <p>None saved.</p>}</div>
        <div><h3 className="mb-1 font-medium">Acceptance criteria</h3><Values values={task.fields.acceptanceCriteria} /></div>
        <div><h3 className="mb-1 font-medium">Model instructions</h3>{task.modelRequirement ? <ModelRequirementList requirement={{...task.modelRequirement,allowed:task.modelRequirement.allowed.map((option) => ({...option}))}} /> : <p>No model instructions saved.</p>}</div>
        <dl className="space-y-2">
          <div><dt className="font-medium">Repository</dt><dd className="break-all">{task.fields.repositoryId ?? 'Not configured'}</dd></div>
          <div><dt className="font-medium">Base commit</dt><dd className="break-all">{task.fields.baseSha ?? 'Not configured'}</dd></div>
          <div><dt className="font-medium">Allowed paths</dt><dd><Values values={task.fields.allowedPaths} /></dd></div>
          <div><dt className="font-medium">Prohibited paths</dt><dd><Values values={task.fields.prohibitedPaths} /></dd></div>
          <div><dt className="font-medium">Proof commands</dt><dd><Values values={task.fields.requiredCommands} /></dd></div>
          <div><dt className="font-medium">Network policy</dt><dd>{task.fields.networkPolicy}</dd></div>
          <div><dt className="font-medium">Secret scope</dt><dd><Values values={task.fields.secretScope} /></dd></div>
          <div><dt className="font-medium">Maximum execution permissions</dt><dd><Values values={task.fields.maxExecutionPermissions} /></dd></div>
          <div><dt className="font-medium">Expected artifact</dt><dd>{task.fields.expectedArtifactType?.replaceAll('_', ' ') ?? 'Not configured'}</dd></div>
        </dl>
        {planning ? <div className="border-t border-[var(--border-subtle)] pt-4"><h3 className="mb-2 font-medium">Planning requirements</h3><TaskPlanningRequirementsView requirements={planning.requirements} evidence={planning.evidence} /></div> : null}
      </div>
    </details>;
}

function choice(value: Readonly<PlanningChoice>): PlanningChoice {
  return { provider: value.provider, model: value.model, effort: value.effort };
}

/**
 * Mutable copies of the frozen `planningRequirements` and `planningSourceEvidence`
 * of one version 3 task, field by field, for the display component. The frozen
 * snapshot is deeply read-only; copying is what makes the projection typed
 * without a cast, and it changes nothing about the values.
 */
function frozenPlanning(task: FrozenV3Task): FrozenPlanning {
  const r = task.planningRequirements;
  const e = task.planningSourceEvidence;
  const requirements: TaskPlanningRequirements | null =
    r === null
      ? null
      : {
          schemaVersion: 1,
          repository:
            r.repository === null
              ? null
              : { connectionId: r.repository.connectionId, baseBranch: r.repository.baseBranch, baseSha: r.repository.baseSha },
          models:
            r.models === null
              ? null
              : {
                  recommended: r.models.recommended === null ? null : choice(r.models.recommended),
                  fallback: r.models.fallback === null ? null : choice(r.models.fallback),
                  allowed: r.models.allowed.map(choice),
                },
          deliverable: r.deliverable === null ? null : { kind: r.deliverable.kind, description: r.deliverable.description },
          verification:
            r.verification === null
              ? null
              : {
                  automated: {
                    commands: [...r.verification.automated.commands],
                    notApplicableReason: r.verification.automated.notApplicableReason,
                  },
                  manual: {
                    steps: [...r.verification.manual.steps],
                    evidence: [...r.verification.manual.evidence],
                    notApplicableReason: r.verification.manual.notApplicableReason,
                  },
                },
          acceptanceWorkflow: [...r.acceptanceWorkflow],
          requiredSkills: r.requiredSkills.map((skill) => ({
            name: skill.name,
            repositoryUrl: skill.repositoryUrl,
            commitSha: skill.commitSha,
            path: skill.path,
            downloadUrl: skill.downloadUrl,
          })),
        };
  const evidence: TaskPlanningSourceEvidence | null =
    e === null
      ? null
      : {
          repository:
            e.repository === null
              ? null
              : {
                  projectId: e.repository.projectId,
                  connectionId: e.repository.connectionId,
                  repositoryUrl: e.repository.repositoryUrl,
                  visibility: e.repository.visibility,
                  baseBranch: e.repository.baseBranch,
                  baseSha: e.repository.baseSha,
                  observedAt: e.repository.observedAt,
                },
          skills: e.skills.map((skill) => ({
            repositoryUrl: skill.repositoryUrl,
            commitSha: skill.commitSha,
            path: skill.path,
            downloadUrl: skill.downloadUrl,
            observedAt: skill.observedAt,
          })),
        };
  return { requirements, evidence };
}

/**
 * Read-only display of the scoped publication read; never links voters to unpublished tasks.
 * Version 1 plans have no waves; versions 2 and 3 carry the same wave order, and version 3 adds
 * each task's frozen planning requirements and the source observations recorded for them. Only
 * these three versions exist. The input is the display projection, not the stored publication.
 */
export function TaskPublicationPlanView({ plan, optionLabel, projectSlug }: { plan: TaskPlanDisplay; optionLabel: string; projectSlug?: string }) {
  const planId = useId();
  const snapshot = plan.request.snapshot;
  const tasks = snapshot.tasks;
  // Versions 2 and 3 both carry waves in roadmap order; version 1 has none.
  const waved = snapshot.schemaVersion === 2 || snapshot.schemaVersion === 3 ? snapshot : null;
  const planning = snapshot.schemaVersion === 3 ? new Map(snapshot.tasks.map((task) => [task.taskId, frozenPlanning(task)])) : null;
  const groups = waved ? [
    ...waved.waves.map((wave, index) => ({ id: wave.id, label: waveLabel(index + 1, wave.name), tasks: waved.tasks.filter(task => task.waveId === wave.id) })),
    { id: 'unassigned', label: 'Unassigned', tasks: waved.tasks.filter(task => task.waveId === null) },
  ].filter(group => group.tasks.length > 0) : [{ id: 'legacy', label: 'Unassigned — no wave was recorded.', tasks }];
  const review = plan.review.status === 'PASSED' || plan.review.status === 'CHANGES_REQUESTED' ? plan.review : null;
  const title = (id: string) => tasks.find((task) => task.taskId === id)?.fields.title ?? id;
  return <section className="td-group min-w-0 space-y-4 break-words" aria-labelledby={`${planId}-title`}>
    <div className="td-group-head"><h2 id={`${planId}-title`}>Quests in this plan</h2><span className="td-group-count">{tasks.length}</span></div>
    <p className="text-sm">Quest instructions are kept exactly as reviewed{approvedAs(optionLabel)}, in roadmap order.</p>
    <FrozenReviewText review={review} titleOf={title} />
    {groups.map(group => <section key={group.id} className="min-w-0 space-y-3"><h3 className="font-medium break-words">{group.label}</h3>{group.tasks.map((task) => (
      <FrozenTaskDetails
        key={task.taskId}
        ordinal={tasks.findIndex(item => item.taskId === task.taskId) + 1}
        task={task}
        dependsOn={task.dependsOnTaskIds.map(title)}
        briefHref={plan.status === 'PUBLISHED' && projectSlug ? `/projects/${projectSlug}/quests/${task.taskId}` : null}
        planning={planning?.get(task.taskId) ?? null}
      />
    ))}</section>)}
    <details className="text-sm"><summary className="cursor-pointer">Plan record</summary><p className="mt-2">This hash identifies the exact quest set that was reviewed:</p><code className="block break-all text-[12px]">{plan.request.snapshotHash}</code></details>
  </section>;
}
