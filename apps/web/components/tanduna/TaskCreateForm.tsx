'use client';

import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_BUDGETS, GAUNTLET_SIZE_CLASSES } from '@multiplayer/domain';
import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  TASK_CREATE_LIMITS, taskCreateUncertain,
  type TaskCreateField, type TaskCreateState, type TaskCreateValues,
} from '../../lib/task-create-form';
import { SubmitButton } from './SubmitButton';

type TaskCreateAction = (state: TaskCreateState, formData: FormData) => Promise<TaskCreateState>;
type ResponseState = TaskCreateState & { responseNumber: number };
const FIELDS: { field: TaskCreateField; label: string; hint?: string; rows?: number; optional?: boolean }[] = [
  { field: 'title', label: 'Title' },
  { field: 'goal', label: 'Goal', hint: 'What should be different when this quest is done?', rows: 2 },
  { field: 'body', label: 'Work instructions', hint: 'Markdown supported.', rows: 6 },
  { field: 'acceptanceCriteria', label: 'Acceptance criteria', hint: 'One observable result per line.', rows: 4 },
  { field: 'allowedPaths', label: 'Allowed paths', hint: 'Optional. One path or pattern per line.', rows: 2, optional: true },
  { field: 'prohibitedPaths', label: 'Excluded paths', hint: 'Optional. One path or pattern per line.', rows: 2, optional: true },
  { field: 'requiredCommands', label: 'Proof commands', hint: 'Optional. One command per line. Commands are saved, not run.', rows: 3, optional: true },
];

export function TaskCreateForm({
  action,
  slug,
  repository = null,
  initial,
}: {
  action: TaskCreateAction;
  slug: string;
  /** What the form starts with, for a quest begun from an issue. */
  initial?: TaskCreateValues | undefined;
  /** Full name of the project's connected repository, which the new task will target. */
  repository?: string | null;
}) {
  const guarded = useMemo(() => guardFormAction(action, (_error, data) => taskCreateUncertain(data)), [action]);
  const recoverable = useMemo(() => async (previous: ResponseState, data: FormData): Promise<ResponseState> => ({
    ...(await guarded(previous, data)), responseNumber: previous.responseNumber + 1,
  }), [guarded]);
  const [state, formAction, pending] = useActionState<ResponseState, FormData>(recoverable, { status: 'idle', responseNumber: 0 });
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== 'idle') summary.current?.focus();
  }, [state]);
  const errors = state.status === 'invalid' ? state.errors : [];

  // Keep browser-entered values intact while the server-rendered form hydrates.
  // Each completed action remounts from its submitted values for error recovery.
  return (
    <form key={state.responseNumber} action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      {state.status !== 'idle' ? (
        <div ref={summary} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          {state.status === 'invalid' ? (
            <><p>Check the highlighted fields.</p><ul className="grid gap-1">
              {errors.map(({ field, message }) => <li key={field}><a href={`#task-create-${field}`}>{message}</a></li>)}
            </ul></>
          ) : <p>{state.message}</p>}
          {state.status === 'uncertain' ? <a href={`/projects/${slug}/quests`} target="_blank" rel="noreferrer" className="td-btn td-btn-sm">Check quest list in another tab</a> : null}
        </div>
      ) : null}
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        <legend className="sr-only">Quest details</legend>
        {FIELDS.map(({ field, label, hint, rows, optional }) => {
          const id = `task-create-${field}`;
          const error = errors.find((item) => item.field === field)?.message;
          const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
          const shared = {
            id, name: field, defaultValue: state.status === 'idle' ? initial?.[field] ?? '' : state.values[field], required: !optional,
            maxLength: TASK_CREATE_LIMITS[field], className: 'td-input w-full',
            'aria-invalid': error ? true as const : undefined, 'aria-describedby': describedBy,
          };
          return <div className="grid gap-2" key={field}>
            <label className="td-label" htmlFor={id}>{label}</label>
            {hint ? <p id={`${id}-hint`} className="td-more !mt-0">{hint}</p> : null}
            {rows ? <textarea {...shared} rows={rows} /> : <input {...shared} autoComplete="off" />}
            {error ? <p id={`${id}-error`} className="text-sm text-[var(--danger)]">{error}</p> : null}
          </div>;
        })}
        <fieldset className="grid gap-2">
          <legend className="td-label mb-2">Size</legend>
          <p className="td-more !mt-0">The most lines a pull request may change.</p>
          <div className="flex flex-wrap gap-x-6">
            {GAUNTLET_SIZE_CLASSES.map((size) => (
              <label key={size} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="sizeClass" value={size} defaultChecked={size === ((state.status !== 'idle' && state.values.sizeClass) || GAUNTLET_DEFAULT_SIZE_CLASS)} />
                <span><b>{size}</b> up to {GAUNTLET_SIZE_BUDGETS[size]} lines</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="td-more !mt-0" data-testid="task-create-repository">
          {repository ? (
            <>Pull requests to <span className="font-mono">{repository}</span> that name this quest are checked by the Gauntlet.</>
          ) : (
            <>No repository is connected, so the Gauntlet cannot check pull requests for this quest. Connect one from the project first.</>
          )}
        </p>
        <p className="td-more !mt-0">Publishing puts it on the quest board for anyone to claim. The paths and proof commands are fixed from then on.</p>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton name="intent" value="publish" pendingLabel="Publishing…">Publish quest</SubmitButton>
          <SubmitButton name="intent" value="draft" pendingLabel="Saving…" className="td-btn">Save draft</SubmitButton>
          <Link href={`/projects/${slug}/quests`} className="td-btn td-btn-ghost">Cancel</Link>
        </div>
      </fieldset>
    </form>
  );
}
