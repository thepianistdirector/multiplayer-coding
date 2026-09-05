'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  CATEGORY_MAX,
  CREATOR_PLAN_LINES,
  CREATOR_PLAN_STATUS,
  CROWDFUNDING_PREREQUISITE,
  KINDS,
  LICENSE_MAX,
  NAME_MAX,
  SLUG_MAX,
  TAGLINE_MAX,
  VISIBILITIES,
  deriveSlug,
  emptyProjectFormValues,
  fieldId,
  isSlugCustom,
  pricingSentence,
  readProjectFormValues,
  type ProjectField,
  type ProjectFormState,
  type ProjectFormValues,
} from '../../lib/project-create-form';
import { kindLabel, visibilityLabel } from './labels';
import { SubmitButton } from './SubmitButton';

type ProjectAction = (state: ProjectFormState, formData: FormData) => Promise<ProjectFormState>;

const VISIBILITY_HELP: Record<string, string> = {
  PUBLIC:
    'Listed in Explore with a public page. Anyone can read it and join for free. Public is a visibility, not a license or a token campaign.',
  UNLISTED: 'Not listed in Explore. Members and invited people can open it.',
  PRIVATE: 'Members and invited people only. Not listed in Explore.',
};

const KIND_HELP: Record<string, string> = {
  OPEN_SOURCE:
    'Code you intend to publish under an open license. MIT is recorded unless you name another under More details; recording it does not verify a repository.',
  COMMUNITY_JAM: 'A community build, for example for a jam.',
  PRIVATE_COMMERCIAL: 'A commercial product built by a company or startup.',
};

const TRANSPORT_FAILURE =
  'The connection failed before the server answered, so it is unknown whether the project was created. Try again; if it was created, the address will show as already taken.';

const REJECTION_TITLE: Record<string, string> = {
  conflict: 'That address is taken.',
  quota: 'Project limit reached.',
  transport: 'The connection failed.',
};

const DETAIL_FIELDS: ReadonlySet<ProjectField> = new Set(['description', 'category', 'license']);

/** Shared initial state object, so the first render is recognised as revision 0 by identity. */
const INITIAL_STATE: ProjectFormState = { status: 'idle' };

/**
 * New-project form on the existing `createProject` contract. Every field is
 * controlled so a failed submission keeps what was typed. The slug follows the
 * name until it is edited by hand; after that a name change never touches it. A
 * lost connection is reported in place; the component never unmounts.
 *
 * After every action response (invalid, conflict, quota, transport) React 19
 * resets the native form, which can leave a controlled radio's DOM `checked`
 * on the first option while state and the help line say otherwise. The `<form>`
 * element is therefore keyed on a response revision: it remounts once per
 * answer and is rebuilt from the state kept here (values, edited slug, both
 * disclosures), so DOM and state agree and a later submission sends the chosen
 * visibility and kind. Typing never changes the revision.
 *
 * Short visible path: name, address and tagline; visibility and kind as compact
 * pills with one help line for the current choice; description, category and
 * license behind one disclosure that opens itself when it holds a value or an
 * error. Same fields, names, values, validation and action as before.
 *
 * Creating is free for every choice. For a public project one closed disclosure
 * states the upcoming creator plan amounts and the crowdfunding prerequisite (an
 * open-source license and a public GitHub repository); nothing in the form reads
 * a plan, counts slots or verifies a repository, and the copy says so once.
 */
export function ProjectCreateForm({ action }: { action: ProjectAction }) {
  const guarded = useMemo(
    () =>
      guardFormAction<ProjectFormState>(action, (_error, formData) => ({
        status: 'rejected',
        reason: 'transport',
        message: TRANSPORT_FAILURE,
        values: readProjectFormValues(formData),
      })),
    [action],
  );
  const [state, formAction, pending] = useActionState<ProjectFormState, FormData>(guarded, INITIAL_STATE);
  const [values, setValues] = useState<ProjectFormValues>(() =>
    state.status === 'idle' ? emptyProjectFormValues() : state.values,
  );
  const [slugEdited, setSlugEdited] = useState<boolean>(() => state.status !== 'idle' && isSlugCustom(state.values));
  const [detailsOpen, setDetailsOpen] = useState<boolean | null>(null);
  const [plansOpen, setPlansOpen] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  // One revision per action response. Adjusted during render so the remounted form
  // is committed in the same pass as the new state, never showing a reset radio.
  const [response, setResponse] = useState<{ state: ProjectFormState; revision: number }>({
    state,
    revision: 0,
  });
  if (response.state !== state) {
    setResponse({ state, revision: response.revision + 1 });
  }

  // After the server answers, focus the summary and open the disclosure if an error lives inside it.
  useEffect(() => {
    if (state.status === 'idle') return;
    summaryRef.current?.focus();
    if (state.status === 'invalid' && state.errors.some((error) => DETAIL_FIELDS.has(error.field))) {
      setDetailsOpen(true);
    }
  }, [state]);

  const errors = state.status === 'invalid' ? state.errors : [];
  const errorFor = (field: ProjectField): string | undefined => errors.find((error) => error.field === field)?.message;

  const setName = (name: string) =>
    setValues((current) => ({ ...current, name, slug: deriveSlug(name, current.slug, slugEdited) }));
  const setSlug = (slug: string) => {
    setSlugEdited(slug.trim().length > 0);
    setValues((current) => ({ ...current, slug }));
  };
  const setField = (field: Exclude<ProjectField, 'name' | 'slug'>, value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  // Read the element state synchronously: React clears `currentTarget` before a deferred updater runs.
  const onToggleDetails = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    setDetailsOpen(open);
  };
  const onTogglePlans = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    setPlansOpen(open);
  };
  const detailsTouched = [values.description, values.category, values.license].some((value) => value.trim().length > 0);
  const detailsError = errors.some((error) => DETAIL_FIELDS.has(error.field));
  const visibilityHelpId = `${fieldId('visibility')}-help`;
  const kindHelpId = `${fieldId('kind')}-help`;

  return (
    <form key={response.revision} action={formAction} noValidate className="td-form mt-6">
      {state.status === 'invalid' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`} before the project can be
            created.
          </p>
          <ul className="grid gap-1">
            {errors.map((error) => (
              <li key={`${error.field}:${error.message}`}>
                <a href={`#${fieldId(error.field)}`}>{error.message}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.status === 'rejected' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {REJECTION_TITLE[state.reason] ?? 'The server did not accept the project.'}
          </p>
          <p>{state.message}</p>
          <p>{state.reason === 'transport' ? 'Your entries are kept below.' : 'Nothing was created. Your entries are kept below.'}</p>
        </div>
      ) : null}

      <div className="grid gap-4">
        <Field
          field="name"
          label="Name"
          value={values.name}
          onChange={setName}
          error={errorFor('name')}
          required
          maxLength={NAME_MAX}
          autoComplete="off"
        />
        <Field
          field="slug"
          label="Address"
          hint={`/p/${values.slug.trim() || '…'} · follows the name until you edit it.`}
          value={values.slug}
          onChange={setSlug}
          error={errorFor('slug')}
          required
          maxLength={SLUG_MAX}
          autoComplete="off"
          mono
        />
        <Field
          field="tagline"
          label="Tagline"
          hint="One line, shown in Explore."
          value={values.tagline}
          onChange={(value) => setField('tagline', value)}
          error={errorFor('tagline')}
          required
          maxLength={TAGLINE_MAX}
        />
      </div>

      <div className="td-field-grid td-field-grid-2">
        <fieldset className="td-fieldset !gap-2" aria-describedby={errorFor('visibility') ? `${fieldId('visibility')}-error` : undefined}>
          <legend className="td-label !mb-0" id={fieldId('visibility')}>
            Who can see it
          </legend>
          <div className="td-choices">
            {VISIBILITIES.map((option) => (
              <Pill
                key={option}
                name="visibility"
                value={option}
                checked={values.visibility === option}
                onChange={() => setField('visibility', option)}
                label={visibilityLabel(option)}
                describedBy={visibilityHelpId}
              />
            ))}
          </div>
          <p id={visibilityHelpId} className="td-hint !mt-0">
            {VISIBILITY_HELP[values.visibility] ?? 'Choose who can see the project.'}
          </p>
          {errorFor('visibility') ? (
            <p id={`${fieldId('visibility')}-error`} className="td-error !mt-0">
              {errorFor('visibility')}
            </p>
          ) : null}
        </fieldset>

        <fieldset className="td-fieldset !gap-2" aria-describedby={errorFor('kind') ? `${fieldId('kind')}-error` : undefined}>
          <legend className="td-label !mb-0" id={fieldId('kind')}>
            Kind
          </legend>
          <div className="td-choices">
            {KINDS.map((option) => (
              <Pill
                key={option}
                name="kind"
                value={option}
                checked={values.kind === option}
                onChange={() => setField('kind', option)}
                label={kindLabel(option)}
                describedBy={kindHelpId}
              />
            ))}
          </div>
          <p id={kindHelpId} className="td-hint !mt-0">
            {KIND_HELP[values.kind] ?? 'Choose what kind of project this is.'}
          </p>
          {errorFor('kind') ? (
            <p id={`${fieldId('kind')}-error`} className="td-error !mt-0">
              {errorFor('kind')}
            </p>
          ) : null}
        </fieldset>
      </div>

      <div className="grid gap-3">
        <p className="td-hint !mt-0" role="status">
          {pricingSentence(values)}
        </p>
        {values.visibility === 'PUBLIC' ? (
          <details className="td-details" open={plansOpen} onToggle={onTogglePlans}>
            <summary>
              Upcoming creator plans
              <span className="td-details-note">not active yet</span>
            </summary>
            <div className="td-details-body grid gap-3">
              <p className="m-0 text-[13px] leading-[1.5] text-[var(--text-secondary)]">{CROWDFUNDING_PREREQUISITE}</p>
              <ul className="m-0 grid gap-1 pl-4 text-[13px] leading-[1.5] text-[var(--text-secondary)]">
                {CREATOR_PLAN_LINES.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p className="td-hint !mt-0">{CREATOR_PLAN_STATUS}</p>
            </div>
          </details>
        ) : null}
      </div>

      <details className="td-details" open={detailsOpen ?? (detailsTouched || detailsError)} onToggle={onToggleDetails}>
        <summary>
          More details
          <span className="td-details-note">optional: description, category, license</span>
        </summary>
        <div className="td-details-body grid gap-4">
          <Field
            field="description"
            label="Description"
            hint="Headings and bullet lists are shown as plain text."
            value={values.description}
            onChange={(value) => setField('description', value)}
            error={errorFor('description')}
            multiline
            rows={4}
          />
          <div className="td-field-grid td-field-grid-2">
            <Field
              field="category"
              label="Category"
              hint="Blank files it under “tools”."
              value={values.category}
              onChange={(value) => setField('category', value)}
              error={errorFor('category')}
              maxLength={CATEGORY_MAX}
              placeholder="games, science, developer-tools"
            />
            <Field
              field="license"
              label="License"
              hint="SPDX identifier. Open source records MIT when blank."
              value={values.license}
              onChange={(value) => setField('license', value)}
              error={errorFor('license')}
              maxLength={LICENSE_MAX}
              placeholder="MIT"
              mono
            />
          </div>
        </div>
      </details>

      <div className="grid gap-2">
        <div className="td-form-actions">
          <SubmitButton pendingLabel="Creating…">Create project</SubmitButton>
          <Link href="/app" className="td-btn" aria-disabled={pending || undefined}>
            Cancel
          </Link>
        </div>
        <p className="td-hint !mt-0">You become the owner; the project starts with four channels.</p>
      </div>
    </form>
  );
}

/* Field primitives -------------------------------------------------------- */

function Field({
  field,
  label,
  hint,
  value,
  onChange,
  error,
  multiline = false,
  rows = 3,
  required = false,
  maxLength,
  placeholder,
  autoComplete,
  mono = false,
}: {
  field: ProjectField;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  autoComplete?: string;
  mono?: boolean;
}) {
  const id = fieldId(field);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter((item): item is string => Boolean(item)).join(' ') || undefined;
  const shared = {
    id,
    name: field,
    value,
    className: mono ? 'td-input font-mono text-[13px]' : 'td-input',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'aria-required': required || undefined,
    maxLength,
    placeholder,
  } as const;
  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
        {required ? <span className="sr-only"> (required)</span> : null}
      </label>
      {multiline ? (
        <textarea
          {...shared}
          rows={rows}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next);
          }}
        />
      ) : (
        <input
          {...shared}
          type="text"
          autoComplete={autoComplete ?? 'off'}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next);
          }}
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

/** A radio rendered as a compact pill. The input stays real for keyboard and assistive technology. */
function Pill({
  name,
  value,
  checked,
  onChange,
  label,
  describedBy,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  label: string;
  describedBy: string;
}) {
  const id = `${name}-${value}`;
  return (
    <label htmlFor={id} className="td-choice-pill">
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        aria-describedby={describedBy}
      />
      {label}
    </label>
  );
}
