'use client';

import Link from 'next/link';
import { TaskCorrectionFindings } from './TaskCorrectionFindings';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  SaveTaskPublicationDraftInput,
  SubmitTaskPublicationDraftInput,
  TaskPublication,
  TaskPublicationDraft,
} from '@multiplayer/server';
import {
  assignPlanTask,
  editableTaskPlan,
  movePlanTask,
  movePlanWave,
  removePlanTask,
  removePlanWave,
  requireTaskDraftResult,
  savedTaskPlanInput,
  selectedPlanTasks,
  taskPlanProblem,
  type EditableTaskPlan,
  type TaskDraftRead,
  type TaskDraftResponse,
} from '../../lib/task-publication-draft-web';
import type {
  PublicationActionResponse,
  PublicationReviewMode,
} from '../../lib/task-publication-web';
import { TaskPublicationWorkspace } from './TaskPublicationWorkspace';
import { TaskPublicationPlan } from './TaskPublicationPlan';

export interface TaskWaveEditorActions {
  get: () => Promise<TaskDraftResponse<TaskDraftRead>>;
  save: (input: SaveTaskPublicationDraftInput) => Promise<TaskDraftResponse<TaskPublicationDraft>>;
  submit: (input: SubmitTaskPublicationDraftInput) => Promise<TaskDraftResponse<TaskPublication>>;
  review: (id: string) => Promise<PublicationActionResponse>;
  getPublication: (id: string) => Promise<PublicationActionResponse>;
}

/** Local preparation never changes the immutable publication; submit sends only the saved revision. */
export function TaskWaveEditor({
  proposalId,
  projectSlug,
  pollStatus: initialPollStatus,
  options,
  tasks,
  initialDraft,
  initialTaskId,
  initialPublication = null,
  reviewMode,
  actions,
}: {
  proposalId: string;
  projectSlug?: string;
  pollStatus: string;
  options: readonly { key: string; label: string; body?: string }[];
  tasks: readonly { id: string; title: string }[];
  initialDraft: TaskPublicationDraft | null;
  initialTaskId?: string | undefined;
  initialPublication?: TaskPublication | null;
  reviewMode: PublicationReviewMode;
  actions: TaskWaveEditorActions;
}) {
  const router = useRouter(),
    formId = useId(),
    nextWaveKey = useRef(0),
    busy = useRef(false),
    mounted = useRef(true),
    errorRef = useRef<HTMLParagraphElement>(null);
  const [saved, setSaved] = useState(initialDraft);
  const [plan, setPlan] = useState(() => editableTaskPlan(initialDraft?.plan, initialTaskId));
  const [publication, setPublication] = useState(initialPublication);
  const [pollStatus, setPollStatus] = useState(initialPollStatus);
  const [pending, setPending] = useState<'save' | 'reload' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false),
    [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [taskChoice, setTaskChoice] = useState('');
  const [openDependencies, setOpenDependencies] = useState<Record<string, boolean>>({});
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const input = savedTaskPlanInput(plan),
    dirty = !saved || JSON.stringify(input) !== JSON.stringify(savedTaskPlanInput(editableTaskPlan(saved.plan)));
  const selected = selectedPlanTasks(plan),
    submitProblem = taskPlanProblem(input, true);
  const locked = publication !== null || pollStatus !== 'DISCUSSION' || needsReload;
  /** Submitted or out of discussion: correction findings are history, not current instructions. */
  const historical = publication !== null || pollStatus !== 'DISCUSSION';
  const taskTitles = new Map(tasks.map(task => [task.id, task.title]));
  const selectedSet = new Set(selected);
  const title = (id: string) => taskTitles.get(id) ?? id;
  const change = (next: EditableTaskPlan) => {
    setPlan(next);
    setConfirmed(false);
    setReplaceConfirmed(false);
    setNotice(null);
  };
  async function run(operation: 'save' | 'reload' | 'submit') {
    if (busy.current) return;
    if (operation === 'reload' && dirty && !publication && !replaceConfirmed && !needsReload) {
      setError('Confirm replacing local edits before loading the saved plan.');
      errorRef.current?.focus();
      return;
    }
    busy.current = true;
    setPending(operation);
    setError(null);
    setNotice(null);
    try {
      if (operation === 'save') {
        const problem = taskPlanProblem(input);
        if (problem) throw new Error(problem);
        const result = await requireTaskDraftResult(
          actions.save({ proposalId, expectedRevision: saved?.revision ?? null, plan: input }),
        );
        if (!mounted.current) return;
        setSaved(result);
        setPlan(editableTaskPlan(result.plan));
        setConfirmed(false);
        setReplaceConfirmed(false);
        setNotice(
          `Saved revision ${result.revision}. Wave names and assignments are still editable.`,
        );
      } else if (operation === 'submit') {
        if (dirty || !saved || !confirmed || submitProblem || locked)
          throw new Error(
            submitProblem ?? 'Save this plan and confirm the frozen submission first.',
          );
        const result = await requireTaskDraftResult(
          actions.submit({ proposalId, expectedDraftRevision: saved.revision }),
        );
        if (!mounted.current) return;
        setPublication(result);
        setNeedsReload(true);
        const read = await requireTaskDraftResult(actions.get());
        if (
          !read.publication ||
          read.publication.id !== result.id ||
          read.publication.request.snapshotHash !== result.request.snapshotHash
        )
          throw new Error(
            'The submitted record was acknowledged but its readback was not confirmed. Reload saved status.',
          );
        if (!mounted.current) return;
        setPublication(read.publication);
        setNeedsReload(false);
        router.refresh();
      } else {
        const read = await requireTaskDraftResult(actions.get());
        if (!mounted.current) return;
        setSaved(read.draft);
        setPlan(editableTaskPlan(read.draft?.plan));
        setPublication(read.publication);
        setPollStatus(read.pollStatus);
        setConfirmed(false);
        setReplaceConfirmed(false);
        setNeedsReload(false);
        setNotice(
          read.publication
            ? 'Submitted plan loaded. Its names and tasks are frozen.'
            : read.draft
              ? `Loaded saved revision ${read.draft.revision}.`
              : 'No saved draft exists for this poll.',
        );
        router.refresh();
      }
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : 'The operation was not confirmed. Your local plan is retained.',
        );
        errorRef.current?.focus();
        if (operation === 'submit') setNeedsReload(true);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  }
  function taskRow(taskId: string, group: string, ids: readonly string[], index: number) {
    const dependencies =
      plan.dependencies.find((row) => row.taskId === taskId)?.dependsOnTaskIds ?? [];
    return (
      <li key={taskId} className="td-box min-w-0 space-y-3">

        <p className="break-words font-medium">
          {index + 1}. {title(taskId)}
        </p>
        <label className="block text-sm">
          Wave for {title(taskId)}
          <select
            className="td-input mt-1 w-full min-w-0"
            value={group}
            aria-label={`Wave for ${title(taskId)}`}
            onChange={(event) => change(assignPlanTask(plan, taskId, event.target.value))}
          >
            <option value="">Unassigned</option>
            {plan.waves.map((wave, i) => (
              <option key={wave.key} value={wave.key}>
                {i + 1}. {wave.name || 'Unnamed wave'}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="td-btn td-btn-sm"
            disabled={index === 0}
            aria-label={`Move task ${title(taskId)} up`}
            onClick={() => change(movePlanTask(plan, taskId, -1))}
          >
            Move up
          </button>
          <button
            type="button"
            className="td-btn td-btn-sm"
            disabled={index === ids.length - 1}
            aria-label={`Move task ${title(taskId)} down`}
            onClick={() => change(movePlanTask(plan, taskId, 1))}
          >
            Move down
          </button>
          <button
            type="button"
            className="td-btn td-btn-ghost td-btn-sm"
            aria-label={`Remove task ${title(taskId)} from plan`}
            onClick={() => change(removePlanTask(plan, taskId))}
          >
            Remove from plan
          </button>
        </div>
        <details className="text-sm" onToggle={event => { const open = event.currentTarget.open; setOpenDependencies(current => ({ ...current, [taskId]: open })); }}>
          <summary className="cursor-pointer">
            Dependencies for {title(taskId)} ({dependencies.length})
          </summary>
          {openDependencies[taskId] ? <div className="mt-2 space-y-2">
            {dependencies.length ? (
              <ul className="space-y-2">
                {dependencies.map((id) => (
                  <li key={id} className="flex flex-wrap items-center gap-2">
                    <span>{title(id)}</span>
                    <button
                      type="button"
                      className="td-btn td-btn-ghost td-btn-sm"
                      aria-label={`Remove dependency ${title(id)} from ${title(taskId)}`}
                      onClick={() =>
                        change({
                          ...plan,
                          dependencies: [
                            ...plan.dependencies.filter((row) => row.taskId !== taskId),
                            {
                              taskId,
                              dependsOnTaskIds: dependencies.filter((value) => value !== id),
                            },
                          ],
                        })
                      }
                    >
                      Remove dependency
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No dependencies saved in this local plan.</p>
            )}
            <label className="block">
              Add dependency for {title(taskId)}
              <select
                value=""
                aria-label={`Add dependency for ${title(taskId)}`}
                className="td-input mt-1 w-full min-w-0"
                onChange={(event) => {
                  if (event.target.value)
                    change({
                      ...plan,
                      dependencies: [
                        ...plan.dependencies.filter((row) => row.taskId !== taskId),
                        { taskId, dependsOnTaskIds: [...dependencies, event.target.value] },
                      ],
                    });
                }}
              >
                <option value="">Choose another selected task</option>
                {selected
                  .filter((id) => id !== taskId && !dependencies.includes(id))
                  .map((id) => (
                    <option key={id} value={id}>
                      {title(id)}
                    </option>
                  ))}
              </select>
            </label>
          </div> : null}
        </details>
      </li>
    );
  }
  return (
    <section className="min-w-0 space-y-5 break-words" aria-labelledby={`${formId}-title`}>
      {saved?.plan.correctionSource && projectSlug ? <TaskCorrectionFindings source={saved.plan.correctionSource} slug={projectSlug} mode={historical ? 'historical' : 'actionable'}/> : null}
      {projectSlug && !historical && selected.length ? <details className="text-sm"><summary className="cursor-pointer">Edit selected task instructions</summary><ul className="mt-2 space-y-2">{selected.map(id=><li key={id}><Link className="underline underline-offset-2" href={`/p/${projectSlug}/tasks/${id}/edit`} target="_blank">{title(id)} · Edit (new tab)</Link></li>)}</ul><p className="mt-2 td-muted">Save changes in each task editor, then return here to save and submit this plan.</p></details> : null}
      <h2 id={`${formId}-title`} className="text-lg font-medium">
        Named waves and task plan
      </h2>
      <p className="text-sm td-muted">
        Waves are ordered groups within this poll’s plan. Save preparation separately; submission
        freezes its names, task assignments, dependencies and exact poll option for review and
        voting.
      </p>
      {error ? (
        <p
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="td-notice text-sm"
          data-tone="danger"
        >
          {error} Local edits are not replaced by a failed operation.
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="td-notice text-sm">
          {notice}
        </p>
      ) : null}
      {publication ? (
        <>
          <TaskPublicationWorkspace
            correctionBase={projectSlug ? `/p/${projectSlug}/proposals` : undefined}
            key={publication.id}
            initialTaskId=""
            tasks={[]}
            polls={[]}
            initialPublication={publication}
            reviewMode={reviewMode}
            reviewAvailable={reviewMode === 'manual'}
            actions={{
              submit: async () => ({ ok: false, error: 'This plan is already submitted.' }),
              review: actions.review,
              get: async (id) => {
                const result = await actions.getPublication(id);
                if (mounted.current && result.ok && result.publication.id === publication.id && result.publication.request.snapshotHash === publication.request.snapshotHash) setPublication(result.publication);
                return result;
              },
            }}
          />
          <TaskPublicationPlan
            publication={publication}
            optionLabel={
              options.find((option) => option.key === publication.optionKey)?.label ??
              publication.optionKey
            }
          />
          {needsReload ? (
            <button
              type="button"
              className="td-btn td-btn-sm"
              disabled={pending !== null}
              onClick={() => void run('reload')}
            >
              Reload submitted plan
            </button>
          ) : null}
        </>
      ) : (
        <>
          <p role="status" className="text-sm">
            {saved
              ? dirty
                ? `Local edits · Based on saved revision ${saved.revision}`
                : `Saved revision ${saved.revision} · Not submitted`
              : 'Local draft · Not saved'}
          </p>
          {pollStatus !== 'DISCUSSION' ? (
            <p className="td-notice">
              Voting has opened or this poll is closed. This plan cannot be saved or submitted. Use
              a new poll for changes.
            </p>
          ) : null}
          {needsReload ? (
            <p className="td-notice">
              Submission was not confirmed. Reload saved plan and status before making another
              change.
            </p>
          ) : null}
          <form
            className="space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              void run('save');
            }}
          >
            <fieldset disabled={pending !== null || locked} className="min-w-0 space-y-5">
              <label className="block text-sm">
                Exact poll option implemented by this plan
                <select
                  className="td-input mt-1 w-full min-w-0"
                  value={plan.optionKey ?? ''}
                aria-label="Exact poll option implemented by this plan"
                  onChange={(event) => change({ ...plan, optionKey: event.target.value || null })}
                >
                  <option value="">Choose an option before submission</option>
                  {options.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label} ({option.key})
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-3">
                <label className="block text-sm">
                  Draft task to add
                  <select
                    className="td-input mt-1 w-full min-w-0"
                    value={taskChoice}
                    aria-label="Draft task to add"
                    onChange={(event) => setTaskChoice(event.target.value)}
                  >
                    <option value="">Choose an unclaimed draft task</option>
                    {tasks
                      .filter((task) => !selectedSet.has(task.id))
                      .map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.title}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="td-btn td-btn-sm"
                  disabled={!taskChoice}
                  onClick={() => {
                    change(assignPlanTask(plan, taskChoice, ''));
                    setTaskChoice('');
                  }}
                >
                  Add task to plan
                </button>
                <p className="text-sm td-muted">
                  New selections start in Unassigned. Removing a task here removes its dependency
                  references from this plan; it does not delete the task.
                </p>
              </div>
              {plan.waves.map((wave, index) => (
                <section
                  key={wave.key}
                  className="min-w-0 space-y-3 rounded border border-[var(--border-subtle)] p-3"
                  aria-label={`Wave ${index + 1}`}
                >
                  <label className="block text-sm">
                    Wave {index + 1} name
                    <input
                      className="td-input mt-1 w-full min-w-0"
                      value={wave.name}
                      maxLength={80}
                      onChange={(event) =>
                        change({
                          ...plan,
                          waves: plan.waves.map((item) =>
                            item.key === wave.key ? { ...item, name: event.target.value } : item,
                          ),
                        })
                      }
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="td-btn td-btn-sm"
                      disabled={index === 0}
                      aria-label={`Move wave ${index + 1} up`}
                      onClick={() => change(movePlanWave(plan, wave.key, -1))}
                    >
                      Move wave up
                    </button>
                    <button
                      type="button"
                      className="td-btn td-btn-sm"
                      disabled={index === plan.waves.length - 1}
                      aria-label={`Move wave ${index + 1} down`}
                      onClick={() => change(movePlanWave(plan, wave.key, 1))}
                    >
                      Move wave down
                    </button>
                    <button
                      type="button"
                      className="td-btn td-btn-ghost td-btn-sm"
                      aria-label={`Remove wave ${index + 1}`}
                      onClick={() => change(removePlanWave(plan, wave.key))}
                    >
                      Remove wave
                    </button>
                  </div>
                  {wave.taskIds.length ? (
                    <ol className="space-y-3">
                      {wave.taskIds.map((id, i) => taskRow(id, wave.key, wave.taskIds, i))}
                    </ol>
                  ) : (
                    <p className="text-sm td-muted">
                      Empty wave. Assign tasks before submission. Removing a wave moves its tasks to
                      Unassigned.
                    </p>
                  )}
                </section>
              ))}
              <button
                type="button"
                className="td-btn td-btn-sm"
                disabled={plan.waves.length >= 32}
                onClick={() =>
                  change({
                    ...plan,
                    waves: [
                      ...plan.waves,
                      { key: `new-${nextWaveKey.current++}`, name: '', taskIds: [] },
                    ],
                  })
                }
              >
                Add named wave
              </button>
              <section className="min-w-0 space-y-3" aria-label="Unassigned tasks">
                <h3 className="font-medium">Unassigned</h3>
                <p className="text-sm td-muted">
                  Tasks without a named wave follow all named groups in the plan.
                </p>
                {plan.unassignedTaskIds.length ? (
                  <ol className="space-y-3">
                    {plan.unassignedTaskIds.map((id, i) =>
                      taskRow(id, '', plan.unassignedTaskIds, i),
                    )}
                  </ol>
                ) : (
                  <p className="text-sm td-muted">No unassigned tasks.</p>
                )}
              </section>
              <button type="submit" className="td-btn td-btn-primary" disabled={!dirty}>
                {pending === 'save' ? 'Saving draft…' : 'Save draft plan'}
              </button>
            </fieldset>
          </form>
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <p className="text-sm">
              {dirty
                ? 'Save local edits before submission. Only the saved revision can be submitted.'
                : (submitProblem ?? 'The saved plan is ready for your submission confirmation.')}
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed}
                disabled={pending !== null || locked || dirty || Boolean(submitProblem)}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                I understand submission freezes the saved waves, tasks and poll. Changes require new
                task versions and a new poll.
              </span>
            </label>
            <button
              type="button"
              className="td-btn td-btn-primary"
              disabled={
                pending !== null ||
                locked ||
                dirty ||
                !saved ||
                !confirmed ||
                Boolean(submitProblem)
              }
              onClick={() => void run('submit')}
            >
              {pending === 'submit' ? 'Submitting saved plan…' : 'Submit saved plan for review'}
            </button>
            {reviewMode === 'disabled' ? (
              <p className="text-sm td-muted">
                Review is not activated here. A submitted plan stays pending until a reviewer is
                available.
              </p>
            ) : null}
          </div>
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            {dirty && !needsReload ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={replaceConfirmed}
                  disabled={pending !== null}
                  onChange={(event) => setReplaceConfirmed(event.target.checked)}
                />
                <span>Replace my local edits with the saved plan when I reload.</span>
              </label>
            ) : null}
            <button
              type="button"
              className="td-btn td-btn-sm"
              disabled={pending !== null || (dirty && !replaceConfirmed && !needsReload)}
              onClick={() => void run('reload')}
            >
              {pending === 'reload' ? 'Loading saved plan…' : 'Reload saved plan'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
