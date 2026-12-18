'use client';

import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_BUDGETS, GAUNTLET_SIZE_CLASSES } from '@multiplayer/domain';
import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  TASK_CREATE_LIMITS, emptyTaskCreateValues, readTaskCreateValues, taskCreateBrief, taskCreateUncertain,
  type TaskCreateField, type TaskCreateState, type TaskCreateValues,
} from '../../lib/task-create-form';
import { SubmitButton } from './SubmitButton';
import { Icon } from './Icon';
import { plural } from './labels';
import { QuestBriefPreview } from './QuestBriefPreview';
import styles from './QuestEditor.module.css';

type TaskCreateAction = (state: TaskCreateState, formData: FormData) => Promise<TaskCreateState>;
type ResponseState = TaskCreateState & { responseNumber: number };
const FIELDS: { field: TaskCreateField; label: string; hint?: string; rows?: number; optional?: boolean }[] = [
  { field: 'title', label: 'Title' },
  { field: 'goal', label: 'Goal', hint: 'What should be different when this quest is done?', rows: 2 },
  { field: 'body', label: 'Work instructions', hint: 'Markdown supported.', rows: 6 },
  { field: 'acceptanceCriteria', label: 'Acceptance criteria', hint: 'One observable result per line.', rows: 4 },
  { field: 'allowedPaths', label: 'Allowed paths', hint: 'Optional. One path or pattern per line.', rows: 2, optional: true },
  { field: 'prohibitedPaths', label: 'Excluded paths', hint: 'Optional. One path or pattern per line.', rows: 2, optional: true },
  { field: 'requiredCommands', label: 'Proof commands', hint: 'Optional. One command per line. Contributors run these checks.', rows: 3, optional: true },
];

const REQUIRED = FIELDS.filter(({ optional }) => !optional);

/** A local reading of the form. No server call, Markdown fetching or validation on each keystroke. */
function QuestSummary({ values }: { values: TaskCreateValues }) {
  const remaining = REQUIRED.filter(({ field }) => !values[field].trim());
  // Counted from the reading that submission and the full preview share.
  const brief = taskCreateBrief(values);
  const [commands, allowed, excluded] = [brief.requiredCommands.length, brief.allowedPaths.length, brief.prohibitedPaths.length];

  return (
    <aside className={styles.summary} aria-labelledby="quest-summary-title">
      <h2 id="quest-summary-title">Quest summary</h2>
      <div className={styles.preview}>
        <strong>{values.title.trim() || 'Untitled quest'}</strong>
        {values.goal.trim() ? <p>{values.goal}</p> : null}
        <ul>
          <li>Size {brief.sizeClass} · {brief.budget} lines</li>
          <li>{plural(brief.acceptanceCriteria.length, 'criterion', 'criteria')}</li>
          <li>{commands ? plural(commands, 'proof command') : 'Manual check'}</li>
          {allowed ? <li>{plural(allowed, 'allowed path')}</li> : null}
          {excluded ? <li>{plural(excluded, 'excluded path')}</li> : null}
        </ul>
      </div>
      <p role="status">{REQUIRED.length - remaining.length} of {REQUIRED.length} required fields filled</p>
      {remaining.length ? (
        <ul className={styles.remaining}>
          {remaining.map(({ field, label }) => (
            <li key={field}>
              <a href={`#task-create-${field}`}>{label}<Icon name="arrow-right" size={14} /></a>
            </li>
          ))}
        </ul>
      ) : null}
    </aside>
  );
}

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
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(initial ?? emptyTaskCreateValues);
  useEffect(() => {
    // The browser may already hold input from before hydration or a restored navigation.
    if (form.current) setValues(readTaskCreateValues(new FormData(form.current)));
    if (state.status !== 'idle') summary.current?.focus();
  }, [state]);
  const errors = state.status === 'invalid' ? state.errors : [];

  // Keep browser-entered values intact while the server-rendered form hydrates.
  // Each completed action remounts from its submitted values for error recovery.
  return (
    <form
      ref={form}
      key={state.responseNumber}
      action={formAction}
      onChange={(event) => setValues(readTaskCreateValues(new FormData(event.currentTarget)))}
      noValidate
      className={styles.editor}
    >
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
      <fieldset disabled={pending} className={styles.fields}>
        <legend className="sr-only">Quest details</legend>
        <h2>Quest brief</h2>
        {FIELDS.map(({ field, label, hint, rows, optional }) => {
          const id = `task-create-${field}`;
          const error = errors.find((item) => item.field === field)?.message;
          const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
          const shared = {
            id, name: field, defaultValue: state.status === 'idle' ? initial?.[field] ?? '' : state.values[field], required: !optional,
            maxLength: TASK_CREATE_LIMITS[field], className: 'td-input w-full',
            'aria-invalid': error ? true as const : undefined, 'aria-describedby': describedBy,
          };
          return (
            <div className={styles.field} key={field}>
              {field === 'allowedPaths' ? <h2>Scope and checks</h2> : null}
              <label className="td-label" htmlFor={id}>{label}</label>
              {hint ? <p id={`${id}-hint`} className="td-hint !mt-0">{hint}</p> : null}
              {rows ? <textarea {...shared} rows={rows} spellCheck={optional ? false : undefined} /> : <input {...shared} autoComplete="off" />}
              {error ? <p id={`${id}-error`} className="td-error">{error}</p> : null}
            </div>
          );
        })}
        <fieldset className="grid min-w-0 gap-2" id="task-create-sizeClass" tabIndex={-1} aria-describedby="quest-size-help">
          <legend className="td-label">Size</legend>
          <p className="td-hint !mt-0" id="quest-size-help">Going over this budget adds a warning. The reviewer decides whether the extra lines are justified.</p>
          <div className={styles.sizes}>
            {GAUNTLET_SIZE_CLASSES.map((size) => (
              <label key={size} className="td-choice">
                <input type="radio" name="sizeClass" value={size} defaultChecked={size === ((state.status === 'idle' ? initial?.sizeClass : state.values.sizeClass) || GAUNTLET_DEFAULT_SIZE_CLASS)} />
                <span><b>{size}</b> {GAUNTLET_SIZE_BUDGETS[size]} lines</span>
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>
      <QuestSummary values={values} />
      <QuestBriefPreview values={values} slug={slug} repository={repository} fields={FIELDS} />
      <fieldset disabled={pending} className={styles.finish}>
        <legend className="sr-only">Save or publish</legend>
        <h2>Before publishing</h2>
        <p data-testid="task-create-repository">
          {repository ? (
            <>Pull requests to <span className="font-mono">{repository}</span> that name this quest are checked by the Gauntlet.</>
          ) : (
            <>No repository is connected, so the Gauntlet could not check pull requests for this quest and it cannot be published yet. Save a draft now. <Link href={`/projects/${slug}/settings`}>Connect a GitHub repository</Link> in the project settings, then publish the draft.</>
          )}
        </p>
        <p>Publishing fixes the paths and proof commands. Public projects also list the quest on the board.</p>
        <div className="flex flex-wrap items-center gap-3">
          {repository ? <SubmitButton name="intent" value="publish" pendingLabel="Publishing…">Publish quest</SubmitButton> : null}
          <SubmitButton name="intent" value="draft" pendingLabel="Saving…" {...(repository ? { className: 'td-btn' } : {})}>Save draft</SubmitButton>
          <Link href={`/projects/${slug}/quests`} className="td-btn td-btn-ghost">Cancel</Link>
        </div>
      </fieldset>
    </form>
  );
}
