'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { canCreateCorrectedDraft, canWithdrawSubmission } from '../../lib/task-publication-eligibility';

/** Narrow presentation contract; root binds actor/project and the existing server methods. */
export interface PublicationView {
  id: string;
  proposalId: string;
  optionKey: string;
  status: 'SUBMITTED' | 'REVIEWED' | 'PUBLISHED' | 'REJECTED' | 'WITHDRAWN';
  withdrawn?: { reason: string; at: number } | null;
  reviewAttempt?: { id: string; startedAt: number; retryAfter: number } | null;
  request: {
    requestId: string;
    snapshotHash: string;
    snapshot: {
      tasks: readonly {
        taskId: string;
        dependsOnTaskIds: readonly string[];
        fields: { title: string };
      }[];
    };
  };
  review: {
    status: 'PENDING' | 'RUNNING' | 'PASSED' | 'CHANGES_REQUESTED' | 'FAILED';
    requestId: string;
    snapshotHash: string;
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW';
    reason?: string;
    summary?: string;
    limitations?: readonly string[];
    findings?: readonly {
      taskId: string | null;
      severity: 'blocking' | 'advisory';
      category: string;
      detail: string;
    }[];
    evidence?: { kind: 'provider' | 'maintainer_agent' | 'fixture'; source?: 'codex_cli' | 'anthropic_messages'; model?: string; responseId?: string; requestedModel?: string; requestedEffort?: string; requestedServiceTier?: string; observedModel?: string | null; runId?: string; cliVersion?: string };
  };
}
export interface PublicationSubmitInput {
  proposalId: string;
  optionKey: string;
  taskIds: readonly string[];
  dependencies?: readonly { taskId: string; dependsOnTaskIds: readonly string[] }[];
}
export interface TaskPublicationActions {
  submit: (input: PublicationSubmitInput) => Promise<PublicationView>;
  review: (publicationId: string) => Promise<PublicationView>;
  get: (publicationId: string) => Promise<PublicationView>;
  /** Present only where the page lets a maintainer withdraw a submission that cannot publish. */
  withdraw?: (publicationId: string, reason: string) => Promise<PublicationView>;
}
export interface PublicationPollChoice {
  id: string;
  title: string;
  status: string;
  options: readonly { key: string; label: string; body?: string }[];
}

export function publicationReviewLabel(publication: PublicationView): string {
  const { review, request } = publication;
  if (review.evidence?.kind === 'fixture') return 'Fixture review only · Not approved';
  if (review.status === 'PASSED') {
    const bound =
      review.requestId === request.requestId &&
      review.snapshotHash === request.snapshotHash &&
      review.scope === 'TEXTUAL_PREPUBLICATION_REVIEW';
    if (bound && review.evidence?.kind === 'maintainer_agent') return "Passed by the maintainer's agent (self-review)";
    return review.evidence?.kind === 'provider' && bound
      ? review.evidence.source === 'codex_cli' ? 'Codex review passed' : 'Provider review passed'
      : 'Review evidence not confirmed';
  }
  if (review.status === 'CHANGES_REQUESTED' && review.evidence?.kind === 'maintainer_agent') return 'Self-review requested changes';
  return {
    PENDING: 'Review pending',
    RUNNING: 'Review running',
    CHANGES_REQUESTED: 'Changes requested',
    FAILED: 'Review failed',
  }[review.status];
}

export async function reloadPublication(
  expected: PublicationView,
  get: TaskPublicationActions['get'],
  onConfirmed?: () => void,
) {
  const saved = await get(expected.id);
  if (saved.id !== expected.id || saved.request.snapshotHash !== expected.request.snapshotHash) {
    throw new Error(
      'The saved publication could not be confirmed. Reload the page before continuing.',
    );
  }
  onConfirmed?.();
  return saved;
}

export function TaskPublicationPanel({
  initialTaskId,
  tasks,
  polls,
  initialPublication = null,
  actions,
  reviewAvailable = false,
  reviewMode = 'manual',
  onReloadPage = () => window.location.reload(),
  onConfirmedReload,
  correctionBase,
}: {
  initialTaskId: string;
  tasks: readonly { id: string; title: string }[];
  polls: readonly PublicationPollChoice[];
  initialPublication?: PublicationView | null;
  actions: TaskPublicationActions;
  reviewAvailable?: boolean;
  reviewMode?: 'manual' | 'remote_codex' | 'disabled';
  onReloadPage?: () => void;
  onConfirmedReload?: () => void;
  correctionBase?: string | undefined;
}) {
  const formId = useId();
  const [publication, setPublication] = useState(initialPublication);
  const [proposalId, setProposalId] = useState('');
  const [optionKey, setOptionKey] = useState('');
  const [taskIds, setTaskIds] = useState<string[]>(
    tasks.some((task) => task.id === initialTaskId) ? [initialTaskId] : [],
  );
  const [dependencies, setDependencies] = useState<Record<string, string[]>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawConfirmed, setWithdrawConfirmed] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const availablePolls = polls.filter((poll) => poll.status === 'DISCUSSION');
  const selectedPoll = availablePolls.find((poll) => poll.id === proposalId);
  const selectedOption = selectedPoll?.options.find((option) => option.key === optionKey);
  const title = (id: string) => tasks.find((task) => task.id === id)?.title ?? publication?.request.snapshot.tasks.find((task) => task.taskId === id)?.fields.title ?? id;
  const toggleTask = (id: string) => {
    setTaskIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
    setDependencies((current) =>
      Object.fromEntries(
        Object.entries(current)
          .filter(([key]) => key !== id)
          .map(([key, values]) => [key, values.filter((value) => value !== id)]),
      ),
    );
    setConfirmed(false);
  };
  const move = (index: number, offset: number) => {
    setTaskIds((current) => {
      const next = [...current];
      const other = index + offset;
      if (other >= 0 && other < next.length)
        [next[index], next[other]] = [next[other]!, next[index]!];
      return next;
    });
    setConfirmed(false);
  };
  const run = async (operation: 'submit' | 'review' | 'reload' | 'withdraw') => {
    if (busy.current) return;
    busy.current = true;
    setPending(operation);
    setError(null);
    try {
      let result: PublicationView;
      if (operation === 'submit') {
        if (!confirmed || !selectedOption || taskIds.length === 0)
          throw new Error(
            'Choose a poll, its exact option and at least one quest, then confirm the frozen submission.',
          );
        result = await actions.submit({
          proposalId,
          optionKey,
          taskIds,
          dependencies: taskIds.map((taskId) => ({
            taskId,
            dependsOnTaskIds: dependencies[taskId] ?? [],
          })),
        });
        if (!mounted.current) return;
        // Acknowledged submission already froze the set, even if a following read fails.
        setPublication(result);
        setNeedsReload(true);
      } else if (operation === 'withdraw') {
        if (!publication || !actions.withdraw) return;
        const reason = withdrawReason.trim();
        if (!reason || reason.length > 500 || !withdrawConfirmed)
          throw new Error('Give a reason of 1 to 500 characters and confirm before withdrawing.');
        result = await actions.withdraw(publication.id, reason);
        if (!mounted.current) return;
        setPublication(result);
        setWithdrawOpen(false);
      } else {
        if (!publication) return;
        result = operation === 'review' ? await actions.review(publication.id) : publication;
        if (!mounted.current) return;
        if (operation === 'review') setNeedsReload(true);
      }
      const saved = await reloadPublication(result, actions.get, () => {
        if (mounted.current) onConfirmedReload?.();
      });
      if (mounted.current) {
        setPublication(saved);
        setNeedsReload(false);
      }
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'The saved publication was not confirmed. Try again or reload its status.',
        );
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  };
  return (
    <section className="min-w-0 space-y-4 break-words" aria-labelledby={`${formId}-title`}>
      <h2 id={`${formId}-title`} className="font-medium">
        Publish a quest set
      </h2>
      <p className="text-sm td-muted">Bind quests to one poll option, request a review, then open voting.</p>
      {error ? (
        <p
          role="alert"
          ref={errorRef}
          tabIndex={-1}
          className="td-notice text-sm"
          data-tone="danger"
        >
          {error} {pending === null && withdrawOpen ? 'Your reason remains here.' : 'Your quest choices remain here.'}
        </p>
      ) : null}
      {pending === 'review' ? (
        <p role="status" className="text-sm">
          Review request in progress. No result is confirmed yet.
        </p>
      ) : null}
      {publication ? (
        <div className="space-y-3 text-sm">
          <p className="font-medium">{publicationReviewLabel(publication)}</p>
          <p>
            Submitted quest content and the linked poll are frozen. Changes require new quest versions
            and a new poll.
          </p>
          {publication.status === 'PUBLISHED' ? (
            <p>Published after poll approval.</p>
          ) : publication.status === 'REJECTED' ? (
            <p>
              The poll rejected this publication. Create a new quest set and poll to propose changes.
            </p>
          ) : publication.status === 'WITHDRAWN' ? (
            <p>
              Withdrawn{publication.withdrawn ? `: ${publication.withdrawn.reason}` : ''}. Its poll and
              quests are closed and stay as history.
            </p>
          ) : publication.status === 'REVIEWED' ? (
            <p>
              The written plan passed review. Open the linked poll and record its exact approved
              option to publish.
            </p>
          ) : null}
          {publication.review.status === 'PENDING' && !reviewAvailable && reviewMode !== 'remote_codex' ? (
            <p>No review has been recorded yet. The maintainer who submitted this plan can have their own agent review it: tanduna.task_publications.review_brief gives it the instructions and frozen plan, and tanduna.task_publications.submit_review records its verdict as a self-review.</p>
          ) : null}
          {reviewMode === 'remote_codex' && publication.review.status === 'PENDING' ? (
            <p>Queued for remote review. The scheduled reviewer checks pending work about every five minutes when running; no result is recorded yet.</p>
          ) : null}
          {publication.review.status === 'RUNNING' ? (
            <p>
              {reviewMode === 'remote_codex' ? 'The saved review is running remotely. Reload status to check its result. The remote reviewer recovers stalled attempts after the server deadline.' : 'The saved review is still running. Reload status to check its result, or retry a stalled review. The server decides when a retry is eligible.'}
            </p>
          ) : null}
          {publication.review.status === 'RUNNING' && publication.reviewAttempt ? (
            <p>
              Server retry time: {new Date(publication.reviewAttempt.retryAfter).toISOString()}. {reviewMode === 'remote_codex' ? 'The scheduled reviewer can recover an expired attempt after this time.' : 'An earlier retry may be refused while the review is still running.'}
            </p>
          ) : null}
          {publication.review.status === 'FAILED' ? (
            <p>
              The review did not complete
              {publication.review.reason
                ? ` (${publication.review.reason.replaceAll('_', ' ')})`
                : ''}
              .{publication.status === 'WITHDRAWN' ? '' : ' Reload status before retrying.'}
            </p>
          ) : null}
          {publication.review.status === 'CHANGES_REQUESTED' ? (
            <div className="space-y-3">
              <p>This plan needs changes before it can proceed to voting. Create editable copies, address the required findings, then submit the new plan. This original submission stays frozen.</p>
              {correctionBase && canCreateCorrectedDraft(publication) ? <Link className="td-btn td-btn-primary" href={`${correctionBase}/${publication.proposalId}/revise`}>Create corrected draft</Link> : null}
              <p><Link className="underline underline-offset-2" href="/guide/task-review-checklist">Quest review checklist</Link></p>
            </div>
          ) : null}
          {publication.review.summary ? <p>{publication.review.summary}</p> : null}
          {(['blocking','advisory'] as const).map(severity => {
            const findings=publication.review.findings?.filter(finding=>finding.severity===severity)??[];
            return findings.length ? <div key={severity}><h3 className="font-medium">{severity==='blocking'?'Required changes':'Suggestions (optional)'}</h3><ul className="list-disc space-y-2 pl-5">{findings.map((finding,index)=><li key={index}>{finding.taskId?<strong>{title(finding.taskId)}: </strong>:null}{finding.detail}</li>)}</ul></div> : null;
          })}
          {publication.review.limitations?.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {publication.review.limitations.map((limitation, index) => (
                <li key={index}>{limitation}</li>
              ))}
            </ul>
          ) : null}
          <details>
            <summary className="cursor-pointer">Frozen quests and review record</summary>
            <div className="mt-2 space-y-2">
              <p className="break-all">
                Poll: {publication.proposalId} · Option: {publication.optionKey}
              </p>
              <ol className="list-decimal space-y-1 pl-5">
                {publication.request.snapshot.tasks.map((task) => (
                  <li key={task.taskId}>
                    {task.fields.title}
                    {task.dependsOnTaskIds.length ? (
                      <span className="block break-all td-muted">
                        Depends on: {task.dependsOnTaskIds.map(title).join(', ')}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
              <p>Snapshot hash identifies this frozen quest set:</p>
              <code className="block break-all text-[12px]">{publication.request.snapshotHash}</code>
              {publication.review.evidence ? (
                <p className="break-all">
                  {publication.review.evidence.kind === 'maintainer_agent' ? <>Review source: the submitting maintainer&apos;s own agent, not observed or verified by Tanduna · Model, as reported: {publication.review.evidence.model}</> : publication.review.evidence.source === 'codex_cli' ? <>Review source: Codex CLI · Requested model: {publication.review.evidence.requestedModel ?? 'Not recorded'} · Requested effort: {publication.review.evidence.requestedEffort ?? 'Not recorded'} · Requested service tier: {publication.review.evidence.requestedServiceTier ?? 'Not recorded'} · Observed model: {publication.review.evidence.observedModel ?? 'Not reported by the CLI'} · Run: {publication.review.evidence.runId} · CLI version: {publication.review.evidence.cliVersion}</> : publication.review.evidence.source === 'anthropic_messages' ? <>Review source: Claude API · Requested model: {publication.review.evidence.requestedModel} · Served by: {publication.review.evidence.model} · Requested effort: {publication.review.evidence.requestedEffort} · Response: {publication.review.evidence.responseId}</> : <>Evidence: {publication.review.evidence.kind} · Model: {publication.review.evidence.model} · Response: {publication.review.evidence.responseId}</>}
                </p>
              ) : null}
            </div>
          </details>
          {needsReload ? <p>Reload saved status before requesting another review.</p> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="td-btn td-btn-sm"
              disabled={pending !== null}
              onClick={() => void run('reload')}
            >
              {pending === 'reload' ? 'Loading status…' : 'Reload saved status'}
            </button>
            {(reviewMode !== 'remote_codex' || publication.review.status === 'FAILED') && publication.status === 'SUBMITTED' &&
            ['PENDING', 'FAILED', 'RUNNING'].includes(publication.review.status) ? (
              <button
                type="button"
                className="td-btn td-btn-primary td-btn-sm"
                disabled={
                  (!reviewAvailable && publication.review.status !== 'RUNNING' && reviewMode !== 'remote_codex') ||
                  needsReload ||
                  pending !== null
                }
                onClick={() => void run('review')}
              >
                {pending === 'review'
                  ? reviewMode === 'remote_codex' ? 'Queueing review…' : 'Requesting review…'
                  : reviewMode === 'remote_codex' ? 'Retry queued review' : publication.review.status === 'RUNNING'
                    ? 'Retry stalled review'
                    : 'Request Tanduna review'}
              </button>
            ) : null}
            {actions.withdraw && canWithdrawSubmission(publication) && !withdrawOpen ? (
              <button type="button" className="td-btn td-btn-sm" disabled={pending !== null} onClick={() => setWithdrawOpen(true)}>
                Withdraw submission…
              </button>
            ) : null}
          </div>
          {actions.withdraw && canWithdrawSubmission(publication) && withdrawOpen ? (
            <form
              className="space-y-3 td-notice"
              aria-label="Withdraw this submission"
              onSubmit={(event) => {
                event.preventDefault();
                void run('withdraw');
              }}
            >
              <p>
                Withdrawing closes this submission for good: its poll is cancelled unless already decided, and its
                quests are cancelled. Nothing is deleted; it stays here as history.
                {publication.review.status === 'CHANGES_REQUESTED' ? ' You can still create a corrected draft from it.' : ''}
              </p>
              <fieldset disabled={pending !== null} className="min-w-0 space-y-3">
                <label className="block" htmlFor={`${formId}-withdraw-reason`}>Reason, kept on the record</label>
                <textarea
                  id={`${formId}-withdraw-reason`}
                  className="td-input w-full min-w-0"
                  rows={2}
                  maxLength={500}
                  required
                  value={withdrawReason}
                  onChange={(event) => setWithdrawReason(event.target.value)}
                />
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={withdrawConfirmed} onChange={(event) => setWithdrawConfirmed(event.target.checked)} />
                  <span>I confirm I want to withdraw this submission.</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="td-btn td-btn-sm td-btn-danger" disabled={!withdrawReason.trim() || !withdrawConfirmed}>
                    {pending === 'withdraw' ? 'Withdrawing…' : 'Withdraw submission'}
                  </button>
                  <button type="button" className="td-btn td-btn-sm" onClick={() => { setWithdrawOpen(false); setWithdrawConfirmed(false); }}>Keep it</button>
                </div>
              </fieldset>
            </form>
          ) : null}
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run('submit');
          }}
        >
          <fieldset disabled={pending !== null} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <label className="block text-sm" htmlFor={`${formId}-poll`}>
                Poll in discussion
              </label>
              <select
                id={`${formId}-poll`}
                className="td-input w-full min-w-0 max-w-full"
                value={proposalId}
                onChange={(event) => {
                  setProposalId(event.target.value);
                  setOptionKey('');
                  setConfirmed(false);
                }}
              >
                <option value="">Choose a poll</option>
                {availablePolls.map((poll) => (
                  <option key={poll.id} value={poll.id}>
                    {poll.title}
                  </option>
                ))}
              </select>
              {selectedPoll ? (
                <p className="break-words text-sm">Selected poll: {selectedPoll.title}</p>
              ) : null}
              {availablePolls.length === 0 ? (
                <p className="text-sm">Create a poll in discussion before submitting quests.</p>
              ) : null}
            </div>
            {selectedPoll ? (
              <div className="space-y-2">
                <label className="block text-sm" htmlFor={`${formId}-option`}>
                  Exact poll option implemented by these quests
                </label>
                <select
                  id={`${formId}-option`}
                  className="td-input w-full min-w-0 max-w-full"
                  value={optionKey}
                  onChange={(event) => {
                    setOptionKey(event.target.value);
                    setConfirmed(false);
                  }}
                >
                  <option value="">Choose an option</option>
                  {selectedPoll.options.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label} ({option.key})
                    </option>
                  ))}
                </select>
                {selectedOption ? (
                  <p className="break-words text-sm">
                    Selected: {selectedOption.label} ({selectedOption.key})
                    {selectedOption.body ? ` — ${selectedOption.body}` : ''}
                  </p>
                ) : null}
              </div>
            ) : null}
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm">Quests to include</legend>
              {tasks.map((task) => (
                <label key={task.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 shrink-0"
                    checked={taskIds.includes(task.id)}
                    onChange={() => toggleTask(task.id)}
                  />
                  <span className="min-w-0 break-words">{task.title}</span>
                </label>
              ))}
            </fieldset>
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Roadmap order and dependencies</h3>
              <ol className="space-y-3">
                {taskIds.map((taskId, index) => (
                  <li
                    key={taskId}
                    className="min-w-0 space-y-2 rounded border border-[var(--border-subtle)] p-3"
                  >
                    <p className="break-words text-sm">
                      {index + 1}. {title(taskId)}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="td-btn td-btn-sm"
                        disabled={index === 0}
                        aria-label={`Move ${title(taskId)} up`}
                        onClick={() => move(index, -1)}
                      >
                        Move up
                      </button>
                      <button
                        type="button"
                        className="td-btn td-btn-sm"
                        disabled={index === taskIds.length - 1}
                        aria-label={`Move ${title(taskId)} down`}
                        onClick={() => move(index, 1)}
                      >
                        Move down
                      </button>
                    </div>
                    {taskIds.length > 1 ? (
                      <details>
                        <summary className="cursor-pointer text-sm">
                          Dependencies for {title(taskId)} ({dependencies[taskId]?.length ?? 0})
                        </summary>
                        <div className="mt-2 space-y-2">
                          {taskIds
                            .filter((id) => id !== taskId)
                            .map((id) => (
                              <label key={id} className="flex items-start gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  className="mt-1 shrink-0"
                                  checked={dependencies[taskId]?.includes(id) ?? false}
                                  onChange={(event) => {
                                    const checked = event.target.checked;
                                    setDependencies((current) => ({
                                      ...current,
                                      [taskId]: checked
                                        ? [...(current[taskId] ?? []), id]
                                        : (current[taskId] ?? []).filter((value) => value !== id),
                                    }));
                                    setConfirmed(false);
                                  }}
                                />
                                <span>Depends on {title(id)}</span>
                              </label>
                            ))}
                        </div>
                      </details>
                    ) : (
                      <p className="text-sm td-muted">No dependencies in this single-task set.</p>
                    )}
                  </li>
                ))}
              </ol>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 shrink-0"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                I understand submission freezes these quests and this poll. Changes require new quest
                versions and a new poll.
              </span>
            </label>
            <button
              type="submit"
              className="td-btn td-btn-primary td-btn-sm"
              disabled={!confirmed || !selectedOption || taskIds.length === 0}
            >
              {pending === 'submit' ? 'Submitting quest set…' : 'Submit frozen quest set'}
            </button>
          </fieldset>
        </form>
      )}
      {error ? (
        <button type="button" className="td-btn td-btn-ghost td-btn-sm" onClick={onReloadPage}>
          Reload page from server
        </button>
      ) : null}
    </section>
  );
}
