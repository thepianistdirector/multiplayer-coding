'use client';

import Link from 'next/link';
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  MAX_OPTIONS,
  MIN_OPTIONS,
  POLICY_ROLES,
  TITLE_MAX,
  advisoryField,
  emptyOption,
  emptyProposalFormValues,
  fieldId,
  isEqualWeightPolicy,
  optionField,
  policyField,
  policyFromForm,
  policySentences,
  previewPolicy,
  readProposalFormValues,
  roleWeightField,
  type FieldError,
  type PollAdvisoryFormValues,
  type PollOptionFormValues,
  type PollPolicyFormValues,
  type ProposalFormState,
  type ProposalFormValues,
} from '../../lib/poll-form';
import { roleLabel } from './labels';
import { SubmitButton } from './SubmitButton';

type ProposalAction = (state: ProposalFormState, formData: FormData) => Promise<ProposalFormState>;
type ClientProposalFormState = ProposalFormState & { responseNumber: number };

/**
 * Proposal + poll authoring form.
 *
 * Every field is controlled so a failed submission keeps what was typed (React
 * resets uncontrolled forms after a server action). The server action returns
 * field errors or a server rejection through `useActionState`; the page only
 * navigates when the server has accepted the proposal.
 */
export function PollProposalForm({
  action,
  slug,
  eligibleRoles,
}: {
  action: ProposalAction;
  slug: string;
  eligibleRoles: string[];
}) {
  const guarded = useMemo(
    () =>
      guardFormAction<ProposalFormState>(action, (_error, formData) => ({
        status: 'transport',
        message:
          'The connection failed before the server answered. It is unknown whether the proposal was saved.',
        values: readProposalFormValues(formData),
      })),
    [action],
  );
  const recoverableAction = useMemo(
    () =>
      async (
        previous: ClientProposalFormState,
        formData: FormData,
      ): Promise<ClientProposalFormState> => ({
        ...(await guarded(previous, formData)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  const [state, formAction, pending] = useActionState<ClientProposalFormState, FormData>(
    recoverableAction,
    {
      status: 'idle',
      responseNumber: 0,
    },
  );
  const [values, setValues] = useState<ProposalFormValues>(() =>
    state.status === 'idle' ? emptyProposalFormValues() : state.values,
  );
  const [optionIds, setOptionIds] = useState<number[]>(() =>
    values.options.map((_, index) => index),
  );
  const nextId = useRef(values.options.length);
  const [openDetails, setOpenDetails] = useState<Record<string, boolean>>({});
  const summaryRef = useRef<HTMLDivElement>(null);

  const errors: FieldError[] = state.status === 'invalid' ? state.errors : [];
  const errorFor = (field: string): string | undefined =>
    errors.find((error) => error.field === field)?.message;
  const hasErrorPrefix = (prefix: string): boolean =>
    errors.some((error) => error.field.startsWith(prefix));

  // After the server answers, move focus to the summary and open any disclosure that holds an error.
  // Runs once per server response (not when rows are added or removed), so focus is never stolen mid-edit.
  const optionIdsRef = useRef(optionIds);
  optionIdsRef.current = optionIds;
  useEffect(() => {
    if (state.status === 'idle') return;
    summaryRef.current?.focus();
    if (state.status !== 'invalid') return;
    const ids = optionIdsRef.current;
    setOpenDetails((current) => {
      const next = { ...current };
      if (state.errors.some((error) => error.field.startsWith('advisory-'))) next.advisory = true;
      if (state.errors.some((error) => error.field.startsWith('policy-'))) next.policy = true;
      state.values.options.forEach((_, index) => {
        if (
          state.errors.some(
            (error) =>
              error.field.startsWith(`option-${index}-estimate`) ||
              error.field.startsWith(`option-${index}-developer`) ||
              error.field === optionField(index, 'risks'),
          )
        ) {
          next[`option-${ids[index] ?? index}`] = true;
        }
      });
      return next;
    });
  }, [state]);

  const setField = <K extends keyof ProposalFormValues>(key: K, value: ProposalFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const setOption = (index: number, key: keyof PollOptionFormValues, value: string) =>
    setValues((current) => ({
      ...current,
      options: current.options.map((option, i) =>
        i === index ? { ...option, [key]: value } : option,
      ),
    }));
  const setAdvisory = (key: keyof PollAdvisoryFormValues, value: string) =>
    setValues((current) => ({ ...current, advisory: { ...current.advisory, [key]: value } }));
  const setPolicy = (key: Exclude<keyof PollPolicyFormValues, 'roleWeights'>, value: string) =>
    setValues((current) => ({ ...current, policy: { ...current.policy, [key]: value } }));
  const setRoleWeight = (role: (typeof POLICY_ROLES)[number], value: string) =>
    setValues((current) => ({
      ...current,
      policy: { ...current.policy, roleWeights: { ...current.policy.roleWeights, [role]: value } },
    }));

  const addOption = () => {
    if (values.options.length >= MAX_OPTIONS) return;
    setValues((current) => ({ ...current, options: [...current.options, emptyOption()] }));
    setOptionIds((current) => [...current, nextId.current]);
    nextId.current += 1;
  };
  const removeOption = (index: number) => {
    if (values.options.length <= MIN_OPTIONS) return;
    setValues((current) => ({
      ...current,
      options: current.options.filter((_, i) => i !== index),
    }));
    setOptionIds((current) => current.filter((_, i) => i !== index));
    // A recommendation pointing at the removed row is cleared; later rows shift down by one.
    setValues((current) => {
      const chosen = current.advisory.recommendedOption;
      if (chosen === '') return current;
      const chosenIndex = Number(chosen);
      if (chosenIndex === index)
        return { ...current, advisory: { ...current.advisory, recommendedOption: '' } };
      if (chosenIndex > index) {
        return {
          ...current,
          advisory: { ...current.advisory, recommendedOption: String(chosenIndex - 1) },
        };
      }
      return current;
    });
  };

  // Read the element state synchronously: React clears `currentTarget` before a deferred updater runs.
  const toggle = (key: string) => (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    setOpenDetails((current) => ({ ...current, [key]: open }));
  };
  const isOpen = (key: string, fallback: boolean): boolean => openDetails[key] ?? fallback;

  const { policy: policyInput, errors: policyPreviewErrors } = policyFromForm(values.policy);
  const preview = policyPreviewErrors.length === 0 ? previewPolicy(policyInput) : null;
  const equalWeights = preview ? isEqualWeightPolicy(preview) : false;
  const advisoryTouched = Object.values(values.advisory).some((value) => value.trim().length > 0);
  const policyTouched =
    Object.values(values.policy.roleWeights).some((value) => value.trim().length > 0) ||
    values.policy.roleWeightCap.trim().length > 0 ||
    values.policy.tenureUnitDays.trim().length > 0 ||
    values.policy.tenureWeightPerUnit.trim().length > 0 ||
    values.policy.tenureWeightCap.trim().length > 0 ||
    values.policy.totalWeightCap.trim().length > 0;

  return (
    <form key={state.responseNumber} action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />

      {state.status === 'invalid' ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="td-notice outline-none"
          data-tone="danger"
        >
          <p className="font-medium text-[var(--text-primary)]">
            {errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`} before
            opening the discussion.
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
      {state.status === 'rejected' || state.status === 'transport' ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="td-notice outline-none"
          data-tone="danger"
        >
          <p className="font-medium text-[var(--text-primary)]">
            {state.status === 'transport'
              ? 'Connection interrupted.'
              : 'The server did not accept the proposal.'}
          </p>
          <p>{state.message}</p>
          {state.status === 'transport' ? (
            <p>
              Your entries are kept below.{' '}
              <Link href={`/p/${slug}/proposals`}>Check the proposal list</Link> before retrying to
              avoid creating a duplicate.
            </p>
          ) : (
            <p>Nothing was saved. Your entries are kept below.</p>
          )}
        </div>
      ) : null}

      <fieldset className="td-fieldset">
        <legend className="td-legend">What is being decided</legend>
        <TextField
          field="title"
          label="Title"
          value={values.title}
          onChange={(value) => setField('title', value)}
          error={errorFor('title')}
          maxLength={TITLE_MAX}
          required
          autoComplete="off"
        />
        <TextField
          field="body"
          label="Description"
          hint="Why this matters, what it depends on, and how people should think about it. Headings and bullet lists are shown as plain text."
          value={values.body}
          onChange={(value) => setField('body', value)}
          error={errorFor('body')}
          multiline
          rows={6}
        />
      </fieldset>

      <fieldset className="td-fieldset">
        <legend className="td-legend">Poll</legend>
        <div role="radiogroup" aria-labelledby="poll-kind-label" className="grid gap-2">
          <p id="poll-kind-label" className="td-label mb-0">
            What members vote on
          </p>
          <ChoiceCard
            name="pollKind"
            value="yes-no"
            checked={values.pollKind === 'yes-no'}
            onChange={() => setField('pollKind', 'yes-no')}
            title="Yes or no"
            body="A single question. Members vote Yes or No."
          />
          <ChoiceCard
            name="pollKind"
            value="options"
            checked={values.pollKind === 'options'}
            onChange={() => setField('pollKind', 'options')}
            title="Compare options"
            body="Two to eight alternatives with explanations, risks, and optional estimates for agent tokens and developer effort."
          />
        </div>

        {values.pollKind === 'options' ? (
          <div className="grid gap-3">
            <ol className="grid gap-3">
              {values.options.map((option, index) => {
                const id = optionIds[index] ?? index;
                const estimateFilled = [
                  option.estimateMin,
                  option.estimateMax,
                  option.estimateBasis,
                  option.estimateProvenance,
                  option.developerMin,
                  option.developerMax,
                  option.developerBasis,
                  option.developerProvenance,
                  option.risks,
                ].some((value) => value.trim().length > 0);
                return (
                  <li key={id} className="td-box" aria-labelledby={`option-${id}-heading`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 id={`option-${id}-heading`} className="td-box-title">
                        Option {index + 1}
                      </h3>
                      {values.options.length > MIN_OPTIONS ? (
                        <button
                          type="button"
                          className="td-btn td-btn-sm"
                          onClick={() => removeOption(index)}
                          disabled={pending}
                          aria-label={`Remove option ${index + 1}`}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-3 grid gap-3">
                      <TextField
                        field={optionField(index, 'label')}
                        label="Label"
                        value={option.label}
                        onChange={(value) => setOption(index, 'label', value)}
                        error={errorFor(optionField(index, 'label'))}
                        required
                        autoComplete="off"
                      />
                      <TextField
                        field={optionField(index, 'explanation')}
                        label="What this option means"
                        hint="A sentence or two: what would be built or changed, and what it depends on."
                        value={option.explanation}
                        onChange={(value) => setOption(index, 'explanation', value)}
                        error={errorFor(optionField(index, 'explanation'))}
                        multiline
                        rows={3}
                        required
                      />
                      <details
                        open={isOpen(
                          `option-${id}`,
                          estimateFilled ||
                            hasErrorPrefix(`option-${index}-estimate`) ||
                            hasErrorPrefix(`option-${index}-developer`),
                        )}
                        onToggle={toggle(`option-${id}`)}
                        className="td-details"
                      >
                        <summary>
                          Effort estimates and risks
                          <span className="td-details-note">optional</span>
                        </summary>
                        <div className="td-details-body grid gap-3">
                          <p className="td-hint mt-0">
                            Inference tokens an agent would likely use to carry out this option. An
                            estimate is not a price, a transfer of provider credit, or measured use.
                            Leave it blank if nobody has estimated it; the poll will say so.
                          </p>
                          <div className="td-field-grid td-field-grid-2">
                            <TextField
                              field={optionField(index, 'estimateMin')}
                              label="Low end (tokens)"
                              value={option.estimateMin}
                              onChange={(value) => setOption(index, 'estimateMin', value)}
                              error={errorFor(optionField(index, 'estimateMin'))}
                              inputMode="numeric"
                              placeholder="For example 50000"
                            />
                            <TextField
                              field={optionField(index, 'estimateMax')}
                              label="High end (tokens)"
                              value={option.estimateMax}
                              onChange={(value) => setOption(index, 'estimateMax', value)}
                              error={errorFor(optionField(index, 'estimateMax'))}
                              inputMode="numeric"
                              placeholder="For example 200000"
                            />
                          </div>
                          <TextField
                            field={optionField(index, 'estimateBasis')}
                            label="How it was estimated"
                            hint="For example: a similar past task, the number of files touched, or a model's dry run."
                            value={option.estimateBasis}
                            onChange={(value) => setOption(index, 'estimateBasis', value)}
                            error={errorFor(optionField(index, 'estimateBasis'))}
                          />
                          <TextField
                            field={optionField(index, 'estimateProvenance')}
                            label="Where the estimate comes from"
                            hint="Who or what produced it and when, for example “Alice, 2026-09-02, from the #planning thread”."
                            value={option.estimateProvenance}
                            onChange={(value) => setOption(index, 'estimateProvenance', value)}
                            error={errorFor(optionField(index, 'estimateProvenance'))}
                          />
                          <fieldset className="mt-2 grid gap-3 border-0 border-t border-solid border-[var(--border-subtle)] pt-4">
                            <legend className="text-[13px] font-medium">Developer effort</legend>
                            <p className="td-hint mt-0">
                              Total human effort in person-minutes, including review. Two people
                              working for one hour is 120 person-minutes. Leave all four fields
                              blank if unknown.
                            </p>
                            <div className="td-field-grid td-field-grid-2">
                              <TextField
                                field={optionField(index, 'developerMin')}
                                label="Low end (person-minutes)"
                                value={option.developerMin}
                                onChange={(value) => setOption(index, 'developerMin', value)}
                                error={errorFor(optionField(index, 'developerMin'))}
                                inputMode="numeric"
                                placeholder="For example 60"
                              />
                              <TextField
                                field={optionField(index, 'developerMax')}
                                label="High end (person-minutes)"
                                value={option.developerMax}
                                onChange={(value) => setOption(index, 'developerMax', value)}
                                error={errorFor(optionField(index, 'developerMax'))}
                                inputMode="numeric"
                                placeholder="For example 180"
                              />
                            </div>
                            <TextField
                              field={optionField(index, 'developerBasis')}
                              label="How effort was estimated"
                              value={option.developerBasis}
                              onChange={(value) => setOption(index, 'developerBasis', value)}
                              error={errorFor(optionField(index, 'developerBasis'))}
                            />
                            <TextField
                              field={optionField(index, 'developerProvenance')}
                              label="Effort estimate source"
                              value={option.developerProvenance}
                              onChange={(value) => setOption(index, 'developerProvenance', value)}
                              error={errorFor(optionField(index, 'developerProvenance'))}
                              hint="The person or analysis behind this estimate, and when it was made."
                            />
                          </fieldset>
                          <TextField
                            field={optionField(index, 'risks')}
                            label="Risks"
                            hint="One per line."
                            value={option.risks}
                            onChange={(value) => setOption(index, 'risks', value)}
                            error={errorFor(optionField(index, 'risks'))}
                            multiline
                            rows={3}
                          />
                        </div>
                      </details>
                    </div>
                  </li>
                );
              })}
            </ol>
            {values.options.length < MAX_OPTIONS ? (
              <div>
                <button
                  type="button"
                  className="td-btn td-btn-sm"
                  onClick={addOption}
                  disabled={pending}
                >
                  Add option
                </button>
              </div>
            ) : (
              <p className="td-hint">A poll compares up to {MAX_OPTIONS} options.</p>
            )}

            <details
              open={isOpen('advisory', advisoryTouched || hasErrorPrefix('advisory-'))}
              onToggle={toggle('advisory')}
              className="td-details"
            >
              <summary>
                Saved recommendation
                <span className="td-details-note">
                  {advisoryTouched ? 'filled in' : 'optional, none'}
                </span>
              </summary>
              <div className="td-details-body grid gap-3">
                <p className="td-hint mt-0">
                  Record a recommendation that already exists, for example from an analysis someone
                  ran and reviewed. Tanduna does not generate one here. It is shown to voters as
                  advice with its source; it never casts a ballot, decides the result, or authorizes
                  work.
                </p>
                <SelectField
                  field={advisoryField('recommendedOption')}
                  label="Recommended option"
                  value={values.advisory.recommendedOption}
                  onChange={(value) => setAdvisory('recommendedOption', value)}
                  error={errorFor(advisoryField('recommendedOption'))}
                >
                  <option value="">None</option>
                  {values.options.map((option, index) => (
                    <option key={optionIds[index] ?? index} value={String(index)}>
                      {option.label.trim()
                        ? `Option ${index + 1}: ${option.label.trim()}`
                        : `Option ${index + 1} (no label yet)`}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  field={advisoryField('explanation')}
                  label="Reasoning"
                  hint="The basis, assumptions and trade-offs behind the recommendation, in the author's words."
                  value={values.advisory.explanation}
                  onChange={(value) => setAdvisory('explanation', value)}
                  error={errorFor(advisoryField('explanation'))}
                  multiline
                  rows={4}
                />
                <div className="td-field-grid td-field-grid-2">
                  <TextField
                    field={advisoryField('source')}
                    label="Source"
                    hint="Who or what produced it, for example “maintainer review” or “planning session on 2026-09-02”."
                    value={values.advisory.source}
                    onChange={(value) => setAdvisory('source', value)}
                    error={errorFor(advisoryField('source'))}
                  />
                  <TextField
                    field={advisoryField('model')}
                    label="Model or method"
                    hint="Name the model if it was AI-assisted, otherwise the method, for example “maintainer judgement”."
                    value={values.advisory.model}
                    onChange={(value) => setAdvisory('model', value)}
                    error={errorFor(advisoryField('model'))}
                  />
                </div>
                <TextField
                  field={advisoryField('provenance')}
                  label="Where to read the full analysis"
                  hint="A channel message, document or link, and when it was written."
                  value={values.advisory.provenance}
                  onChange={(value) => setAdvisory('provenance', value)}
                  error={errorFor(advisoryField('provenance'))}
                />
              </div>
            </details>
          </div>
        ) : null}
      </fieldset>

      <details
        open={isOpen('policy', policyTouched || hasErrorPrefix('policy-'))}
        onToggle={toggle('policy')}
        className="td-details"
      >
        <summary>
          Vote weighting
          <span className="td-details-note">
            {preview
              ? equalWeights
                ? 'every ballot counts 1'
                : 'role or tenure additions'
              : 'needs attention'}
          </span>
        </summary>
        <div className="td-details-body grid gap-5">
          <div className="grid gap-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <p>
              By default every eligible member&apos;s ballot counts 1. You can add weight for
              project roles and for time on the project, each with a cap. When a maintainer opens
              voting, the roster of eligible members and each member&apos;s weight are frozen for
              this poll; members who join later are not included.
            </p>
            <p>
              Eligible: members whose role can post in project channels ({eligibleRoles.join(', ')}
              ). Membership through an organization follows the same rule. Weight changes what a
              ballot counts, never whether an agent may run work.
            </p>
          </div>

          <fieldset className="td-fieldset">
            <legend className="td-label">Additions for project roles</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {POLICY_ROLES.map((role) => (
                <TextField
                  key={role}
                  field={roleWeightField(role)}
                  label={roleLabel(role)}
                  value={values.policy.roleWeights[role]}
                  onChange={(value) => setRoleWeight(role, value)}
                  error={errorFor(roleWeightField(role))}
                  inputMode="numeric"
                  placeholder="0"
                  compact
                />
              ))}
            </div>
            <TextField
              field={policyField('roleWeightCap')}
              label="Most a role can add"
              hint="Leave blank to use the largest role addition above."
              value={values.policy.roleWeightCap}
              onChange={(value) => setPolicy('roleWeightCap', value)}
              error={errorFor(policyField('roleWeightCap'))}
              inputMode="numeric"
              compact
            />
          </fieldset>

          <fieldset className="td-fieldset">
            <legend className="td-label">Additions for time on the project</legend>
            <div className="td-field-grid td-field-grid-3">
              <TextField
                field={policyField('tenureWeightPerUnit')}
                label="Added per period"
                value={values.policy.tenureWeightPerUnit}
                onChange={(value) => setPolicy('tenureWeightPerUnit', value)}
                error={errorFor(policyField('tenureWeightPerUnit'))}
                inputMode="numeric"
                placeholder="0"
                compact
              />
              <TextField
                field={policyField('tenureUnitDays')}
                label="Period length (days)"
                hint="Blank means 30 days."
                value={values.policy.tenureUnitDays}
                onChange={(value) => setPolicy('tenureUnitDays', value)}
                error={errorFor(policyField('tenureUnitDays'))}
                inputMode="numeric"
                placeholder="30"
                compact
              />
              <TextField
                field={policyField('tenureWeightCap')}
                label="Most tenure can add"
                hint="Required when a period adds weight."
                value={values.policy.tenureWeightCap}
                onChange={(value) => setPolicy('tenureWeightCap', value)}
                error={errorFor(policyField('tenureWeightCap'))}
                inputMode="numeric"
                compact
              />
            </div>
          </fieldset>

          <TextField
            field={policyField('totalWeightCap')}
            label="Most a single ballot can count"
            hint="Leave blank for 1 plus the role cap plus the tenure cap."
            value={values.policy.totalWeightCap}
            onChange={(value) => setPolicy('totalWeightCap', value)}
            error={errorFor(policyField('totalWeightCap'))}
            inputMode="numeric"
            compact
          />

          <p className="td-hint mt-0">
            Contributed capacity: not counted. There is no measured contribution source yet, so this
            component stays at 0 and cannot be turned on here.
          </p>

          <div className="td-box">
            <p className="td-box-title">How a ballot will count</p>
            {preview ? (
              <ul
                className="mt-2 grid gap-1 pl-4 text-[13px] text-[var(--text-secondary)]"
                style={{ listStyle: 'disc' }}
              >
                {policySentences(preview).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="td-box-text">
                Fix the highlighted weighting fields to see the summary.
              </p>
            )}
          </div>
        </div>
      </details>

      <div className="grid gap-3">
        <div className="td-form-actions">
          <SubmitButton pendingLabel="Opening discussion…">Open discussion</SubmitButton>
          <Link href={`/p/${slug}/proposals`} className="td-btn">
            Cancel
          </Link>
        </div>
        <p className="td-hint">
          The proposal opens in discussion. A maintainer opens voting later, which freezes who can
          vote and how much each ballot counts. Nothing is saved until the server accepts it.
        </p>
      </div>
    </form>
  );
}

/* Field primitives -------------------------------------------------------- */

function describedBy(hintId: string | undefined, errorId: string | undefined): string | undefined {
  const ids = [hintId, errorId].filter((id): id is string => Boolean(id));
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function TextField({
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
  inputMode,
  placeholder,
  autoComplete,
  compact = false,
}: {
  field: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  maxLength?: number;
  inputMode?: 'numeric' | 'text';
  placeholder?: string;
  autoComplete?: string;
  compact?: boolean;
}) {
  const id = fieldId(field);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const shared = {
    id,
    name: field,
    value,
    className: 'td-input',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy(hintId, errorId),
    'aria-required': required || undefined,
  } as const;
  return (
    <div className="td-field">
      <label htmlFor={id} className={compact ? 'td-label !mb-1 !text-[12px]' : 'td-label'}>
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
          inputMode={inputMode}
          placeholder={placeholder}
          autoComplete={autoComplete ?? 'off'}
          maxLength={maxLength}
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

function SelectField({
  field,
  label,
  value,
  onChange,
  error,
  children,
}: {
  field: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  children: ReactNode;
}) {
  const id = fieldId(field);
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
      </label>
      <select
        id={id}
        name={field}
        value={value}
        onChange={(event) => {
          const next = event.target.value;
          onChange(next);
        }}
        className="td-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={errorId}
      >
        {children}
      </select>
      {error ? (
        <p id={errorId} className="td-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ChoiceCard({
  name,
  value,
  checked,
  onChange,
  title,
  body,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  body: string;
}) {
  const id = `${name}-${value}`;
  return (
    <label htmlFor={id} className="td-choice">
      <input id={id} type="radio" name={name} value={value} checked={checked} onChange={onChange} />
      <span className="min-w-0">
        <span className="td-choice-title">{title}</span>
        <span className="td-choice-body">{body}</span>
      </span>
    </label>
  );
}
