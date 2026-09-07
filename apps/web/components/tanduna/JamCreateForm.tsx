'use client';

import { usePrehydrationDraft } from './usePrehydrationDraft';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  JAM_DESCRIPTION_MAX,
  JAM_NAME_MAX,
  JAM_SLUG_MAX,
  deriveJamSlug,
  emptyJamFormValues,
  isJamSlugCustom,
  jamFieldId,
  readJamFormValues,
  type JamField,
  type JamFormState,
  type JamFormValues,
} from '../../lib/jam-form';
import { SubmitButton } from './SubmitButton';

type JamAction = (state: JamFormState, formData: FormData) => Promise<JamFormState>;

const TRANSPORT_FAILURE =
  'The connection failed before the server answered, so it is unknown whether the build jam was created. Try again; if it was created, the address will show as already in use.';

const REJECTION_TITLE: Record<string, string> = {
  conflict: 'That address is in use.',
  forbidden: 'Build jam creation is unavailable.',
  transport: 'The connection failed.',
};

export function JamCreateForm({ action }: { action: JamAction }) {
  const guarded = useMemo(
    () =>
      guardFormAction<JamFormState>(action, (_error, formData) => ({
        status: 'rejected',
        reason: 'transport',
        message: TRANSPORT_FAILURE,
        values: readJamFormValues(formData),
      })),
    [action],
  );
  const [state, formAction, pending] = useActionState<JamFormState, FormData>(guarded, { status: 'idle' });
  const [values, setValues] = useState<JamFormValues>(() =>
    state.status === 'idle' ? emptyJamFormValues() : state.values,
  );
  const [slugEdited, setSlugEdited] = useState(() => state.status !== 'idle' && isJamSlugCustom(state.values));
  const summaryRef = useRef<HTMLDivElement>(null);
  const formId = usePrehydrationDraft(({ data }) => { const early = readJamFormValues(data); setValues(early); setSlugEdited(isJamSlugCustom(early)); });

  useEffect(() => {
    if (state.status !== 'idle') summaryRef.current?.focus();
  }, [state]);

  const errors = state.status === 'invalid' ? state.errors : [];
  const errorFor = (field: JamField): string | undefined => errors.find((error) => error.field === field)?.message;
  const setName = (name: string) =>
    setValues((current) => ({ ...current, name, slug: deriveJamSlug(name, current.slug, slugEdited) }));
  const setSlug = (slug: string) => {
    setSlugEdited(slug.trim().length > 0);
    setValues((current) => ({ ...current, slug }));
  };

  return (
    <form id={formId} action={formAction} noValidate className="td-form mt-6">
      {state.status === 'invalid' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`} before the build jam can be
            created.
          </p>
          <ul className="grid gap-1">
            {errors.map((error) => (
              <li key={`${error.field}:${error.message}`}>
                <a href={`#${jamFieldId(error.field)}`}>{error.message}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {state.status === 'rejected' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {REJECTION_TITLE[state.reason] ?? 'The server did not accept the build jam.'}
          </p>
          <p>{state.message}</p>
          <p>Your entries are kept below.</p>
        </div>
      ) : null}

      <fieldset disabled={pending} className="grid min-w-0 gap-5"><legend className="sr-only">Build jam details</legend>
      <JamFieldControl
        field="name"
        label="Name"
        value={values.name}
        onChange={setName}
        error={errorFor('name')}
        maxLength={JAM_NAME_MAX}
        required
      />
      <JamFieldControl
        field="slug"
        label="Address"
        hint={`/jams/${values.slug.trim() || '...'} follows the name until you edit it.`}
        value={values.slug}
        onChange={setSlug}
        error={errorFor('slug')}
        maxLength={JAM_SLUG_MAX}
        required
        mono
      />
      <JamFieldControl
        field="description"
        label="Description"
        hint="Tell teams what to build and what the jam is for."
        value={values.description}
        onChange={(description) => setValues((current) => ({ ...current, description }))}
        error={errorFor('description')}
        maxLength={JAM_DESCRIPTION_MAX}
        required
        multiline
      />

      <div className="td-box">
        <p className="td-box-title">Schedule</p>
        <p className="td-box-text">The build jam starts when it is created and ends 14 days later. Times are recorded in UTC.</p>
      </div>

      <div className="td-form-actions">
        <SubmitButton pendingLabel="Creating...">Create build jam</SubmitButton>
        {pending ? (
          <button type="button" className="td-btn" disabled>
            Cancel
          </button>
        ) : (
          <Link href="/app" className="td-btn">
            Cancel
          </Link>
        )}
      </div>
      </fieldset>
    </form>
  );
}

function JamFieldControl({
  field,
  label,
  hint,
  value,
  onChange,
  error,
  maxLength,
  required = false,
  multiline = false,
  mono = false,
}: {
  field: JamField;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  maxLength: number;
  required?: boolean;
  multiline?: boolean;
  mono?: boolean;
}) {
  const id = jamFieldId(field);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const className = mono ? 'td-input font-mono text-[13px]' : 'td-input';

  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
        {required ? <span className="sr-only"> (required)</span> : null}
      </label>
      {multiline ? (
        <textarea
          id={id}
          name={field}
          value={value}
          rows={5}
          maxLength={maxLength}
          className={className}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          aria-required={required || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          name={field}
          type="text"
          value={value}
          maxLength={maxLength}
          autoComplete="off"
          className={className}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          aria-required={required || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {hint ? (
        <p id={hintId} className="td-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="td-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
