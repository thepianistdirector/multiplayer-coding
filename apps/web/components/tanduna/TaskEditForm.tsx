'use client';

import { usePrehydrationDraft } from './usePrehydrationDraft';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import { readTaskEditValues, TASK_EDIT_LIMITS, taskEditUncertain, type TaskEditAction, type TaskEditState, type TaskEditValues } from '../../lib/task-edit-form';
import { SubmitButton } from './SubmitButton';

type ResponseState = TaskEditState & { responseNumber: number };
const TEXT_FIELDS = [
  { field: 'title', label: 'Title', rows: 0 },
  { field: 'goal', label: 'Goal', rows: 2 },
  { field: 'body', label: 'Work instructions', rows: 6 },
] as const;
export function TaskEditForm({ action, slug, taskId, initialValues, textOnly = false }: {
  action: TaskEditAction; slug: string; taskId: string; initialValues: TaskEditValues;
  /** A published quest: only its text can change. */
  textOnly?: boolean;
}) {
  const guarded = useMemo(() => guardFormAction(action, (_error, data) => taskEditUncertain(data)), [action]);
  const recoverable = useMemo(() => async (previous: ResponseState, data: FormData): Promise<ResponseState> => ({ ...(await guarded(previous, data)), responseNumber: previous.responseNumber + 1 }), [guarded]);
  const [state, formAction, pending] = useActionState<ResponseState, FormData>(recoverable, { status: 'idle', responseNumber: 0 });
  const [values, setValues] = useState(initialValues);
  const formId = usePrehydrationDraft(({ data }) => setValues({ ...readTaskEditValues(data), expectedRevision: initialValues.expectedRevision }));
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => { if (state.status !== 'idle') summary.current?.focus(); }, [state]);
  const errors = state.status === 'invalid' ? state.errors : [];
  const criteriaError = errors.find((item) => item.field === 'acceptanceCriteria')?.message;
  const focusCriterion = (index: number) => requestAnimationFrame(() => document.getElementById(`task-edit-criterion-${index}`)?.focus());
  const moveCriterion = (index: number, offset: number) => {
    setValues((current) => {
      const criteria = [...current.acceptanceCriteria];
      const target = index + offset;
      if (target < 0 || target >= criteria.length) return current;
      [criteria[index], criteria[target]] = [criteria[target]!, criteria[index]!];
      return { ...current, acceptanceCriteria: criteria };
    });
    focusCriterion(index + offset);
  };
  const taskPath = `/p/${slug}/tasks/${taskId}`;
  return (
    <form id={formId} key={state.responseNumber} action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="expectedRevision" value={values.expectedRevision} />
      {state.status !== 'idle' ? (
        <div ref={summary} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          {state.status === 'invalid' ? <><p>Check the highlighted fields.</p><ul>{errors.map(({ field, message }) => <li key={`${field}:${message}`}><a href={`#task-edit-${field}`}>{message}</a></li>)}</ul></> : <p>{state.message}</p>}
          <a href={taskPath} target="_blank" rel="noreferrer">Check saved quest in another tab</a>
        </div>
      ) : null}
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        <legend className="sr-only">Quest instructions</legend>
        {TEXT_FIELDS.map(({ field, label, rows }) => {
          const id = `task-edit-${field}`;
          const error = errors.find((item) => item.field === field)?.message;
          const shared = { id, name: field, value: values[field], required: true, maxLength: TASK_EDIT_LIMITS[field], className: 'td-input w-full', 'aria-invalid': error ? true as const : undefined, 'aria-describedby': error ? `${id}-error` : undefined, onChange: (event: { currentTarget: { value: string } }) => { const value = event.currentTarget.value; setValues((current) => ({ ...current, [field]: value })); } };
          return <div key={field} className="grid gap-2"><label htmlFor={id} className="td-label">{label}</label>{rows ? <textarea {...shared} rows={rows} /> : <input {...shared} autoComplete="off" />}{error ? <p id={`${id}-error`} className="td-error">{error}</p> : null}</div>;
        })}
        <fieldset id="task-edit-acceptanceCriteria" tabIndex={-1} className="grid min-w-0 gap-3" aria-describedby={criteriaError ? 'task-edit-criteria-error' : 'task-edit-criteria-hint'}>
          <legend className="td-legend pt-3">Acceptance criteria</legend>
          <p id="task-edit-criteria-hint" className="td-hint">One observable result per item. Markdown and line breaks are kept. Items appear in this order in the saved brief.</p>
          {values.acceptanceCriteria.map((criterion, index) => (
            <div key={index} className="grid min-w-0 gap-2">
              <label htmlFor={`task-edit-criterion-${index}`} className="td-label">Criterion {index + 1}</label>
              <textarea id={`task-edit-criterion-${index}`} name="acceptanceCriteria" rows={3} value={criterion} required maxLength={TASK_EDIT_LIMITS.acceptanceCriteria} className="td-input w-full" aria-invalid={criteriaError ? true : undefined} onChange={(event) => { const value = event.currentTarget.value; setValues((current) => ({ ...current, acceptanceCriteria: current.acceptanceCriteria.map((item, position) => position === index ? value : item) })); }} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="td-btn td-btn-sm" disabled={index === 0} aria-label={`Move criterion ${index + 1} up`} onClick={() => moveCriterion(index, -1)}>Move up</button>
                <button type="button" className="td-btn td-btn-sm" disabled={index === values.acceptanceCriteria.length - 1} aria-label={`Move criterion ${index + 1} down`} onClick={() => moveCriterion(index, 1)}>Move down</button>
                <button type="button" className="td-btn td-btn-sm" disabled={values.acceptanceCriteria.length === 1} aria-label={`Remove criterion ${index + 1}`} onClick={() => { setValues((current) => ({ ...current, acceptanceCriteria: current.acceptanceCriteria.filter((_, position) => position !== index) })); focusCriterion(Math.max(0, index - 1)); }}>Remove</button>
              </div>
            </div>
          ))}
          {criteriaError ? <p id="task-edit-criteria-error" className="td-error">{criteriaError}</p> : null}
          <button type="button" className="td-btn td-btn-sm justify-self-start" onClick={() => { setValues((current) => ({ ...current, acceptanceCriteria: [...current.acceptanceCriteria, ''] })); focusCriterion(values.acceptanceCriteria.length); }}>Add criterion</button>
        </fieldset>
        {textOnly ? <p className="td-hint">The paths and proof commands were fixed when you published. For different ones, close this quest and create a new one.</p> : null}
        {/* Hidden rather than removed: the save sends them back as they were. */}
        <div className={textOnly ? 'hidden' : 'grid min-w-0 gap-5'}>
        {([
          { field: 'allowedPaths', label: 'Allowed paths', item: 'Allowed path' },
          { field: 'prohibitedPaths', label: 'Excluded paths', item: 'Excluded path' },
          { field: 'requiredCommands', label: 'Proof commands', item: 'Proof command' },
        ] as const).map(({ field, label, item }) => {
          const error = errors.find((entry) => entry.field === field)?.message;
          return <fieldset key={field} id={`task-edit-${field}`} tabIndex={-1} className="grid min-w-0 gap-3" aria-describedby={`task-edit-${field}-hint${error ? ` task-edit-${field}-error` : ''}`}>
            <legend className="td-legend pt-3">{label}</legend>
            <p id={`task-edit-${field}-hint`} className="td-hint">Optional. One {field === 'requiredCommands' ? 'command' : 'path or pattern'} per item. Order and line breaks are kept.{field === 'requiredCommands' ? ' Commands are saved, not run.' : ''}</p>
            {values[field].map((value, index) => <div key={index} className="grid min-w-0 gap-2">
              <label className="td-label" htmlFor={`task-edit-${field}-${index}`}>{item} {index + 1}</label>
              <textarea id={`task-edit-${field}-${index}`} name={field} rows={field === 'requiredCommands' ? 3 : 2} value={value} maxLength={TASK_EDIT_LIMITS[field]} spellCheck={false} className="td-input w-full font-mono" aria-invalid={error ? true : undefined} onChange={(event) => { const text = event.currentTarget.value; setValues((current) => ({ ...current, [field]: current[field].map((entry, position) => position === index ? text : entry) })); }} />
              <button type="button" className="td-btn td-btn-sm justify-self-start" aria-label={`Remove ${item.toLowerCase()} ${index + 1}`} onClick={() => { setValues((current) => ({ ...current, [field]: current[field].filter((_, position) => position !== index) })); requestAnimationFrame(() => document.getElementById(`task-edit-${field}-add`)?.focus()); }}>Remove</button>
            </div>)}
            {error ? <p id={`task-edit-${field}-error`} className="td-error">{error}</p> : null}
            <button id={`task-edit-${field}-add`} type="button" className="td-btn td-btn-sm justify-self-start" onClick={() => { const index = values[field].length; setValues((current) => ({ ...current, [field]: [...current[field], ''] })); requestAnimationFrame(() => document.getElementById(`task-edit-${field}-${index}`)?.focus()); }}>Add {item.toLowerCase()}</button>
          </fieldset>;
        })}
        {([
          { field: 'baseSha', label: 'Base commit', hint: 'Optional. The full commit SHA the work starts from (40 or 64 hex characters). Publication review compares it with the plan.', maxLength: 64, mono: true },
          { field: 'expectedArtifactType', label: 'Deliverable kind', hint: 'Optional. What the quest delivers, for example pull_request. Publication review compares it with the plan.', maxLength: TASK_EDIT_LIMITS.expectedArtifactType, mono: false },
        ] as const).map(({ field, label, hint, maxLength, mono }) => {
          const id = `task-edit-${field}`;
          const error = errors.find((item) => item.field === field)?.message;
          return <div key={field} className="grid gap-2"><label htmlFor={id} className="td-label">{label}</label><p id={`${id}-hint`} className="td-hint !mt-0">{hint}</p><input id={id} name={field} value={values[field] ?? ''} maxLength={maxLength} autoComplete="off" spellCheck={false} className={`td-input w-full${mono ? ' font-mono' : ''}`} aria-invalid={error ? true : undefined} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} onChange={(event) => { const value = event.currentTarget.value; setValues((current) => ({ ...current, [field]: value })); }} />{error ? <p id={`${id}-error`} className="td-error">{error}</p> : null}</div>;
        })}
        </div>
        <div className="flex flex-wrap items-center gap-3"><SubmitButton pendingLabel="Saving revision…">Save revision</SubmitButton><Link href={taskPath} className="td-btn td-btn-ghost">Cancel</Link></div>
      </fieldset>
    </form>
  );
}
