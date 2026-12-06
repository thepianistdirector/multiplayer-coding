'use client';

import { usePrehydrationDraft } from './usePrehydrationDraft';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  ORGANIZATION_NAME_MAX,
  SLUG_MAX,
  deriveOrganizationSlug,
  emptyOrganizationFormValues,
  isOrganizationSlugCustom,
  organizationFieldId,
  readOrganizationFormValues,
  type OrganizationField,
  type OrganizationFormState,
  type OrganizationFormValues,
} from '../../lib/organization-form';
import { SubmitButton } from './SubmitButton';

type OrganizationAction = (
  state: OrganizationFormState,
  formData: FormData,
) => Promise<OrganizationFormState>;

const TRANSPORT_FAILURE =
  'The connection failed before the server answered. Your organization may have been created. Retry to check.';

const REJECTION_TITLE: Record<string, string> = {
  conflict: 'That address is taken.',
  forbidden: 'Organization creation is unavailable.',
  transport: 'The connection failed.',
};

export function OrganizationCreateForm({ action }: { action: OrganizationAction }) {
  const guarded = useMemo(
    () =>
      guardFormAction<OrganizationFormState>(action, (_error, formData) => ({
        status: 'rejected',
        reason: 'transport',
        message: TRANSPORT_FAILURE,
        values: readOrganizationFormValues(formData),
      })),
    [action],
  );
  const [state, formAction, pending] = useActionState<OrganizationFormState, FormData>(guarded, {
    status: 'idle',
  });
  const [values, setValues] = useState<OrganizationFormValues>(() =>
    state.status === 'idle' ? emptyOrganizationFormValues() : state.values,
  );
  const [slugEdited, setSlugEdited] = useState(() =>
    state.status === 'idle' ? false : isOrganizationSlugCustom(state.values),
  );
  const summaryRef = useRef<HTMLDivElement>(null);
  const formId = usePrehydrationDraft(({ data }) => {
    const early = readOrganizationFormValues(data);
    setValues(early);
    setSlugEdited(isOrganizationSlugCustom(early));
  });

  useEffect(() => {
    if (state.status !== 'idle') summaryRef.current?.focus();
  }, [state]);

  const errors = state.status === 'invalid' ? state.errors : [];
  const errorFor = (field: OrganizationField) => errors.find((error) => error.field === field)?.message;

  const setName = (name: string) => {
    setValues((current) => ({
      ...current,
      name,
      slug: deriveOrganizationSlug(name, current.slug, slugEdited),
    }));
  };
  const setSlug = (slug: string) => {
    setSlugEdited(slug.trim().length > 0);
    setValues((current) => ({ ...current, slug }));
  };

  return (
    <form id={formId} action={formAction} noValidate className="td-form mt-6">
      {state.status === 'invalid' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`} before the organization can
            be created.
          </p>
          <ul className="grid gap-1">
            {errors.map((error) => (
              <li key={`${error.field}:${error.message}`}>
                <a href={`#${organizationFieldId(error.field)}`}>{error.message}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.status === 'rejected' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {REJECTION_TITLE[state.reason] ?? 'The server did not accept the organization.'}
          </p>
          <p>{state.message}</p>
          <p>Your entries are kept below.</p>
          {state.existingOrganization ? (
            <Link href={`/o/${state.existingOrganization.slug}`} className="td-btn td-btn-sm" aria-label={`Open ${state.existingOrganization.name}`}>Open</Link>
          ) : null}
        </div>
      ) : null}

      <fieldset disabled={pending} className="grid min-w-0 gap-4">
        <legend className="sr-only">Organization details</legend>
        <Field
          field="name"
          label="Name"
          value={values.name}
          onChange={setName}
          error={errorFor('name')}
          maxLength={ORGANIZATION_NAME_MAX}
        />
        <Field
          field="slug"
          label="Address"
          hint={`/o/${values.slug.trim() || '…'} · follows the name until you edit it.`}
          value={values.slug}
          onChange={setSlug}
          error={errorFor('slug')}
          maxLength={SLUG_MAX}
          mono
        />
      </fieldset>

      <div className="grid gap-2">
        <div className="td-form-actions">
          <SubmitButton pendingLabel="Creating…">Create organization</SubmitButton>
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
        <p className="td-hint !mt-0">You become the owner. Projects and members can then share this identity.</p>
      </div>
    </form>
  );
}

function Field({
  field,
  label,
  hint,
  value,
  onChange,
  error,
  maxLength,
  mono = false,
}: {
  field: OrganizationField;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  maxLength: number;
  mono?: boolean;
}) {
  const id = organizationFieldId(field);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter((item): item is string => Boolean(item)).join(' ') || undefined;
  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
        <span className="sr-only"> (required)</span>
      </label>
      <input
        id={id}
        name={field}
        type="text"
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        aria-required="true"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={mono ? 'td-input font-mono text-[13px]' : 'td-input'}
        onChange={(event) => onChange(event.target.value)}
      />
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
