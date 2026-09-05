import { useId } from 'react';
import Link from 'next/link';
import type { TaskPublication } from '@multiplayer/server';
import { PlainMarkdown } from './PlainMarkdown';
import { ModelRequirementList } from './TaskModel';

function Values({ values }: { values: readonly string[] }) {
  return values.length ? <ol className="list-decimal space-y-1 pl-5">{values.map((value, index) => <li key={index} className="break-words">{value}</li>)}</ol> : <p className="td-muted">None saved.</p>;
}

/** Read-only snapshot returned by the scoped publication read; never links voters to unpublished tasks. */
export function TaskPublicationPlan({ publication, optionLabel, projectSlug }: { publication: TaskPublication; optionLabel: string; projectSlug?: string }) {
  const planId = useId();
  const snapshot = publication.request.snapshot;
  const tasks = snapshot.tasks;
  const groups = snapshot.schemaVersion === 2 ? [
    ...snapshot.waves.map((wave, index) => ({ id: wave.id, label: `Wave ${index + 1}: ${wave.name}`, tasks: snapshot.tasks.filter(task => task.waveId === wave.id) })),
    { id: 'unassigned', label: 'Unassigned', tasks: snapshot.tasks.filter(task => task.waveId === null) },
  ].filter(group => group.tasks.length > 0) : [{ id: 'legacy', label: 'Unassigned — no wave was recorded.', tasks }];
  const review = publication.review.status === 'PASSED' || publication.review.status === 'CHANGES_REQUESTED' ? publication.review : null;
  const title = (id: string) => tasks.find((task) => task.taskId === id)?.fields.title ?? id;
  return <section className="td-group min-w-0 space-y-4 break-words" aria-labelledby={`${planId}-title`}>
    <div className="td-group-head"><h2 id={`${planId}-title`}>Frozen task plan</h2><span className="td-group-count">{tasks.length}</span></div>
    <p className="text-sm">These immutable instructions implement {optionLabel} ({publication.optionKey}), in the roadmap order below. Approval of this exact option publishes the tasks; it does not execute or accept their work.</p>
    {review?.summary ? <p className="text-sm">Recorded review: {review?.summary}</p> : null}
    {review?.findings?.length ? <div className="text-sm"><h3 className="font-medium">Review findings</h3><Values values={review?.findings.map((finding) => `${finding.severity === 'blocking' ? 'Required change' : 'Suggestion'}${finding.taskId ? ` · ${title(finding.taskId)}` : ''}: ${finding.detail}`)} /></div> : null}
    {review?.limitations?.length ? <div className="text-sm"><h3 className="font-medium">Review limitations</h3><Values values={review?.limitations} /></div> : null}
    {groups.map(group => <section key={group.id} className="min-w-0 space-y-3"><h3 className="font-medium break-words">{group.label}</h3>{group.tasks.map((task) => <details key={task.taskId} className="td-box min-w-0">
      <summary className="cursor-pointer break-words font-medium">{tasks.findIndex(item => item.taskId === task.taskId) + 1}. {task.fields.title}</summary>
      <div className="mt-4 space-y-4 text-sm">
        {publication.status === 'PUBLISHED' && projectSlug ? <p><Link className="td-link" href={`/projects/${projectSlug}/tasks/${task.taskId}`}>Open published task brief</Link></p> : null}
        <p>Frozen revision {task.revision}. Depends on: {task.dependsOnTaskIds.length ? task.dependsOnTaskIds.map(title).join(', ') : 'None'}.</p>
        <div><h3 className="mb-1 font-medium">Objective</h3>{task.fields.goal.trim() ? <PlainMarkdown source={task.fields.goal} /> : <p>None saved.</p>}</div>
        <div><h3 className="mb-1 font-medium">Work instructions</h3>{task.fields.body.trim() ? <PlainMarkdown source={task.fields.body} /> : <p>None saved.</p>}</div>
        <div><h3 className="mb-1 font-medium">Acceptance criteria</h3><Values values={task.fields.acceptanceCriteria} /></div>
        <div><h3 className="mb-1 font-medium">Model instructions</h3>{task.modelRequirement ? <ModelRequirementList requirement={{...task.modelRequirement,allowed:task.modelRequirement.allowed.map((option) => ({...option}))}} /> : <p>No model instructions saved.</p>}</div>
        <dl className="space-y-2">
          <div><dt className="font-medium">Repository</dt><dd className="break-all">{task.fields.repositoryId ?? 'Not configured'}</dd></div>
          <div><dt className="font-medium">Base commit</dt><dd className="break-all">{task.fields.baseSha ?? 'Not configured'}</dd></div>
          <div><dt className="font-medium">Allowed paths</dt><dd><Values values={task.fields.allowedPaths} /></dd></div>
          <div><dt className="font-medium">Prohibited paths</dt><dd><Values values={task.fields.prohibitedPaths} /></dd></div>
          <div><dt className="font-medium">Required commands</dt><dd><Values values={task.fields.requiredCommands} /></dd></div>
          <div><dt className="font-medium">Network policy</dt><dd>{task.fields.networkPolicy}</dd></div>
          <div><dt className="font-medium">Secret scope</dt><dd><Values values={task.fields.secretScope} /></dd></div>
          <div><dt className="font-medium">Maximum execution permissions</dt><dd><Values values={task.fields.maxExecutionPermissions} /></dd></div>
          <div><dt className="font-medium">Expected artifact</dt><dd>{task.fields.expectedArtifactType?.replaceAll('_', ' ') ?? 'Not configured'}</dd></div>
        </dl>
      </div>
    </details>)}</section>)}
    <details className="text-sm"><summary className="cursor-pointer">Frozen plan record</summary><p className="mt-2">This snapshot hash identifies the exact task set submitted for review:</p><code className="block break-all text-xs">{publication.request.snapshotHash}</code></details>
  </section>;
}
