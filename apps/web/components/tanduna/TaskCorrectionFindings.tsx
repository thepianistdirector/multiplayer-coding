'use client';

import Link from 'next/link';
import type { TaskPublicationCorrectionSource } from '@multiplayer/server';

/**
 * `actionable` (default) addresses an editable corrected draft and links to task editors.
 * `historical` records the original review once the corrected plan is submitted or the poll
 * has left discussion: same provenance, scope and links, no edit links or draft instructions.
 */
export type TaskCorrectionFindingsMode = 'actionable' | 'historical';

export function TaskCorrectionFindings({ source, slug, mode = 'actionable' }: { source: TaskPublicationCorrectionSource; slug: string; mode?: TaskCorrectionFindingsMode }) {
  const historical = mode === 'historical';
  return <section className="space-y-3 text-sm break-words" aria-label="Original review findings" data-mode={mode}>
    <h2 className="font-medium">{historical ? 'Original review findings' : 'Changes to address in this draft'}</h2>
    {historical
      ? <p>These findings belong to the original submission. This plan is no longer editable here; check its current status below.</p>
      : <p>This plan began as copies of the previous submission. Address the findings in the quest editors, then save and submit this plan for its own review.</p>}
    <p>{source.review.summary}</p>
    {(['blocking','advisory'] as const).map(severity=>{
      const findings=source.review.findings.filter(f=>f.severity===severity);
      const heading = severity==='blocking'
        ? (historical ? 'Required changes in the original review' : 'Required changes')
        : (historical ? 'Suggestions in the original review' : 'Suggestions (optional)');
      return findings.length ? <div key={severity}><h3 className="font-medium">{heading}</h3><ul className="list-disc space-y-2 pl-5">{findings.map((finding,index)=>{
        const task=historical ? undefined : source.taskIds.find(row=>row.sourceId===finding.taskId);
        return <li key={index}>{finding.detail}{task ? <> <Link className="underline underline-offset-2" href={`/p/${slug}/tasks/${task.draftId}/edit`} target="_blank">Edit this quest (new tab)</Link></> : null}</li>;
      })}</ul></div> : null;
    })}
    <p className="td-muted">The original review covered the selected alternative. Other poll alternatives were copied for context, without a review claim. No previous votes or recommendation were copied.</p>
    <p><Link className="underline underline-offset-2" href={`/p/${slug}/proposals/${source.proposalId}/tasks`}>Original frozen plan and review</Link> · <Link className="underline underline-offset-2" href="/guide/task-review-checklist">Quest review checklist</Link></p>
  </section>;
}
