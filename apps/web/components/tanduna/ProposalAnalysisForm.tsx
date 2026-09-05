'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  analysisAdvisoryField,
  analysisFieldId,
  analysisOptionField,
  readProposalAnalysisFormValues,
  type ProposalAnalysisAdvisoryField,
  type ProposalAnalysisFormState,
  type ProposalAnalysisFormValues,
  type ProposalAnalysisOptionContext,
  type ProposalAnalysisOptionField,
} from '../../lib/proposal-analysis-form';
import { ManualAnalysisSection, PollAnalysisRequest } from './PollAnalysisRequest';
import { PollAnalysisDraftReview } from './PollAnalysisDraftReview';
import { SubmitButton } from './SubmitButton';
import { Tag } from './Tag';

type ProposalAnalysisAction = (
  state: ProposalAnalysisFormState,
  formData: FormData,
) => Promise<ProposalAnalysisFormState>;
type ClientProposalAnalysisFormState = ProposalAnalysisFormState & { responseNumber: number };

const TRANSPORT_FAILURE =
  'The connection failed before the server answered, so it is unknown whether the analysis was saved. Your draft is still here. Reload the poll before retrying if another editor may have changed it.';

const REJECTION_TITLE: Record<'stale' | 'server' | 'transport', string> = {
  stale: 'The proposal changed.',
  server: 'The analysis was not saved.',
  transport: 'The connection failed.',
};

export function ProposalAnalysisForm({
  action,
  slug,
  proposalId,
  proposalTitle,
  proposalBody,
  optionContexts,
  initialValues,
  readCurrentRevision,
}: {
  action: ProposalAnalysisAction;
  slug: string;
  proposalId: string;
  proposalTitle: string;
  proposalBody: string;
  optionContexts: ProposalAnalysisOptionContext[];
  initialValues: ProposalAnalysisFormValues;
  readCurrentRevision: () => Promise<{ revision: number; optionKeys: string[]; canEdit: boolean }>;
}) {
  const optionKeys = useMemo(() => optionContexts.map((option) => option.key), [optionContexts]);
  const guarded = useMemo(
    () =>
      guardFormAction<ProposalAnalysisFormState>(action, (_error, formData) => ({
        status: 'rejected',
        reason: 'transport',
        message: TRANSPORT_FAILURE,
        values: readProposalAnalysisFormValues(formData, optionKeys),
      })),
    [action, optionKeys],
  );
  const recoverableAction = useMemo(
    () =>
      async (
        previous: ClientProposalAnalysisFormState,
        formData: FormData,
      ): Promise<ClientProposalAnalysisFormState> => ({
        ...(await guarded(previous, formData)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  const [state, formAction, pending] = useActionState<ClientProposalAnalysisFormState, FormData>(recoverableAction, {
    status: 'idle',
    responseNumber: 0,
  });
  const [values, setValues] = useState(initialValues);
  const summaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status !== 'idle') summaryRef.current?.focus();
  }, [state]);

  const errors = state.status === 'invalid' ? state.errors : [];
  const errorFor = (field: string): string | undefined =>
    errors.find((error) => error.field === field)?.message;
  const setOption = (index: number, field: ProposalAnalysisOptionField, value: string) => {
    setValues((current) => ({
      ...current,
      options: current.options.map((option, optionIndex) =>
        optionIndex === index ? { ...option, [field]: value } : option,
      ),
    }));
  };
  const setAdvisory = (field: ProposalAnalysisAdvisoryField, value: string) => {
    setValues((current) => ({
      ...current,
      advisory: { ...current.advisory, [field]: value },
    }));
  };

  return (
    <>
      <PollAnalysisRequest
        projectSlug={slug}
        proposalId={proposalId}
        proposalRevision={Number(initialValues.expectedRevision)}
        optionCount={optionContexts.length}
        pollPath={`/p/${slug}/proposals/${proposalId}`}
        manualEditorId="manual-analysis"
        renderReview={(outcome) => (
          <PollAnalysisDraftReview
            key={outcome.draft.responseId}
            outcome={outcome}
            saved={initialValues}
            current={values}
            options={optionContexts}
            projectSlug={slug}
            proposalId={proposalId}
            revision={Number(initialValues.expectedRevision)}
            blocked={pending || (state.status === 'rejected' && state.reason === 'stale')}
            onTransfer={setValues}
            readCurrentRevision={readCurrentRevision}
          />
        )}
      />
      <ManualAnalysisSection id="manual-analysis">
    <form key={state.responseNumber} action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="proposalId" value={proposalId} />
      <input type="hidden" name="expectedRevision" value={values.expectedRevision} />

      {state.status === 'invalid' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {errors.length === 1 ? 'One thing needs attention.' : `${errors.length} things need attention.`}
          </p>
          <ul className="grid gap-1">
            {errors.map((error, index) => (
              <li key={`${error.field ?? 'form'}:${index}:${error.message}`}>
                {error.field ? <a href={`#${analysisFieldId(error.field)}`}>{error.message}</a> : error.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.status === 'rejected' ? (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">{REJECTION_TITLE[state.reason]}</p>
          <p>{state.message}</p>
          <p>Your text and recommendation choice are kept below.</p>
        </div>
      ) : null}

      <section className="td-box" aria-labelledby="analysis-scope-title">
        <div className="td-tags">
          <p id="analysis-scope-title" className="td-box-title">
            Analysis scope
          </p>
          <Tag tone="neutral">Revision {values.expectedRevision}</Tag>
          <Tag tone="warning">Before voting</Tag>
        </div>
        <p className="td-box-text mt-2">
          This updates estimates, risks, and a saved recommendation only. The proposal text, option labels, option
          order, option keys, and voting rules stay fixed. Once voting opens, analysis is frozen.
        </p>
        <dl className="td-kv mt-3">
          <dt>Proposal</dt>
          <dd>{proposalTitle}</dd>
          <dt>Description</dt>
          <dd className="whitespace-pre-wrap">{proposalBody.trim() || 'No description recorded.'}</dd>
        </dl>
      </section>

      <fieldset className="td-fieldset">
        <legend className="td-legend">Option analysis</legend>
        <p className="td-hint mt-0">
          Estimates are optional. If you add one, record both ends of the range, its basis, and its source. Developer
          effort is combined people time in person-minutes, not a delivery date.
        </p>
        <div className="grid gap-4">
          {optionContexts.map((option, index) => {
            const optionValues = values.options[index]!;
            return (
              <section key={option.key} className="td-option !block" aria-labelledby={`analysis-option-${index}-title`}>
                <div className="td-option-head">
                  <h2 id={`analysis-option-${index}-title`} className="td-option-title">
                    {index + 1}. {option.label}
                  </h2>
                  <Tag tone="muted" dot={false}>
                    {option.key}
                  </Tag>
                </div>
                <p className="td-option-text mt-1 whitespace-pre-wrap">
                  {option.explanation.trim() || 'No explanation recorded.'}
                </p>

                <div className="mt-4 grid gap-5">
                  <fieldset className="td-fieldset">
                    <legend className="td-label !mb-0">Agent token estimate</legend>
                    <div className="td-field-grid td-field-grid-2">
                      <TextField
                        field={analysisOptionField(index, 'tokenMin')}
                        label="Low tokens"
                        value={optionValues.tokenMin}
                        onChange={(value) => setOption(index, 'tokenMin', value)}
                        error={errorFor(analysisOptionField(index, 'tokenMin'))}
                        inputMode="numeric"
                        placeholder="Unknown"
                      />
                      <TextField
                        field={analysisOptionField(index, 'tokenMax')}
                        label="High tokens"
                        value={optionValues.tokenMax}
                        onChange={(value) => setOption(index, 'tokenMax', value)}
                        error={errorFor(analysisOptionField(index, 'tokenMax'))}
                        inputMode="numeric"
                        placeholder="Unknown"
                      />
                    </div>
                    <div className="td-field-grid td-field-grid-2">
                      <TextField
                        field={analysisOptionField(index, 'tokenBasis')}
                        label="Estimate basis"
                        value={optionValues.tokenBasis}
                        onChange={(value) => setOption(index, 'tokenBasis', value)}
                        error={errorFor(analysisOptionField(index, 'tokenBasis'))}
                        hint="Assumptions and work included in this range."
                      />
                      <TextField
                        field={analysisOptionField(index, 'tokenSource')}
                        label="Estimate source"
                        value={optionValues.tokenSource}
                        onChange={(value) => setOption(index, 'tokenSource', value)}
                        error={errorFor(analysisOptionField(index, 'tokenSource'))}
                        hint="Who or what produced it, and when."
                      />
                    </div>
                  </fieldset>

                  <fieldset className="td-fieldset">
                    <legend className="td-label !mb-0">Developer effort estimate</legend>
                    <div className="td-field-grid td-field-grid-2">
                      <TextField
                        field={analysisOptionField(index, 'developerMin')}
                        label="Low person-minutes"
                        value={optionValues.developerMin}
                        onChange={(value) => setOption(index, 'developerMin', value)}
                        error={errorFor(analysisOptionField(index, 'developerMin'))}
                        inputMode="numeric"
                        placeholder="Unknown"
                      />
                      <TextField
                        field={analysisOptionField(index, 'developerMax')}
                        label="High person-minutes"
                        value={optionValues.developerMax}
                        onChange={(value) => setOption(index, 'developerMax', value)}
                        error={errorFor(analysisOptionField(index, 'developerMax'))}
                        inputMode="numeric"
                        placeholder="Unknown"
                      />
                    </div>
                    <div className="td-field-grid td-field-grid-2">
                      <TextField
                        field={analysisOptionField(index, 'developerBasis')}
                        label="Effort basis"
                        value={optionValues.developerBasis}
                        onChange={(value) => setOption(index, 'developerBasis', value)}
                        error={errorFor(analysisOptionField(index, 'developerBasis'))}
                        hint="People work included, such as implementation and review."
                      />
                      <TextField
                        field={analysisOptionField(index, 'developerSource')}
                        label="Effort source"
                        value={optionValues.developerSource}
                        onChange={(value) => setOption(index, 'developerSource', value)}
                        error={errorFor(analysisOptionField(index, 'developerSource'))}
                        hint="Who estimated it and when."
                      />
                    </div>
                  </fieldset>

                  <TextField
                    field={analysisOptionField(index, 'risks')}
                    label="Risks"
                    value={optionValues.risks}
                    onChange={(value) => setOption(index, 'risks', value)}
                    error={errorFor(analysisOptionField(index, 'risks'))}
                    hint="One risk per line. Blank means no risks recorded."
                    multiline
                    rows={3}
                  />
                </div>
              </section>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="td-fieldset">
        <legend className="td-legend">Saved recommendation</legend>
        <p className="td-hint mt-0">
          Record or review a recommendation, then save it with its source, method and provenance.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice
            name="analysis-advisory-mode"
            value="none"
            checked={values.advisory.mode === 'none'}
            onChange={() => setValues((current) => ({ ...current, advisory: { ...current.advisory, mode: 'none' } }))}
            title="No saved recommendation"
            body="Remove the recommendation while keeping option analysis."
          />
          <Choice
            name="analysis-advisory-mode"
            value="saved"
            checked={values.advisory.mode === 'saved'}
            onChange={() => setValues((current) => ({ ...current, advisory: { ...current.advisory, mode: 'saved' } }))}
            title="Save a recommendation"
            body="Attach reviewed reasoning and its provenance."
          />
        </div>

        {values.advisory.mode === 'saved' ? (
          <div className="grid gap-4">
            <SelectField
              field={analysisAdvisoryField('recommendedOptionKey')}
              label="Recommended option"
              value={values.advisory.recommendedOptionKey}
              onChange={(value) => setAdvisory('recommendedOptionKey', value)}
              error={errorFor(analysisAdvisoryField('recommendedOptionKey'))}
            >
              <option value="">Choose an option</option>
              {optionContexts.map((option, index) => (
                <option key={option.key} value={option.key}>
                  {index + 1}. {option.label}
                </option>
              ))}
            </SelectField>
            <TextField
              field={analysisAdvisoryField('explanation')}
              label="Reasoning"
              value={values.advisory.explanation}
              onChange={(value) => setAdvisory('explanation', value)}
              error={errorFor(analysisAdvisoryField('explanation'))}
              hint="Assumptions and trade-offs in the author’s own words."
              multiline
              rows={4}
            />
            <div className="td-field-grid td-field-grid-2">
              <TextField
                field={analysisAdvisoryField('source')}
                label="Source"
                value={values.advisory.source}
                onChange={(value) => setAdvisory('source', value)}
                error={errorFor(analysisAdvisoryField('source'))}
                hint="Who or what produced the recommendation."
              />
              <TextField
                field={analysisAdvisoryField('model')}
                label="Method or model"
                value={values.advisory.model}
                onChange={(value) => setAdvisory('model', value)}
                error={errorFor(analysisAdvisoryField('model'))}
                hint="For example, maintainer review or an exact AI model."
              />
            </div>
            <TextField
              field={analysisAdvisoryField('provenance')}
              label="Where to read the analysis"
              value={values.advisory.provenance}
              onChange={(value) => setAdvisory('provenance', value)}
              error={errorFor(analysisAdvisoryField('provenance'))}
              hint="A channel message, document, or link, with its date."
            />
          </div>
        ) : (
          <HiddenAdvisoryFields values={values.advisory} />
        )}
      </fieldset>

      <div className="grid gap-3">
        <div className="td-form-actions">
          <SubmitButton pendingLabel="Saving analysis…">Save analysis</SubmitButton>
          <Link href={`/p/${slug}/proposals/${proposalId}`} className="td-btn">
            Cancel
          </Link>
        </div>
        <p className="td-hint">
          Nothing is reported as saved until the current proposal revision is accepted and persistence succeeds.
        </p>
      </div>
    </form>
      </ManualAnalysisSection>
    </>
  );
}

function HiddenAdvisoryFields({ values }: { values: ProposalAnalysisFormValues['advisory'] }) {
  return (
    <>
      {(Object.keys(values) as Array<keyof typeof values>)
        .filter((field): field is ProposalAnalysisAdvisoryField => field !== 'mode')
        .map((field) => (
          <input key={field} type="hidden" name={analysisAdvisoryField(field)} value={values[field]} />
        ))}
    </>
  );
}

function describedBy(hintId: string | undefined, errorId: string | undefined): string | undefined {
  const ids = [hintId, errorId].filter((id): id is string => Boolean(id));
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function TextField({
  field,
  label,
  value,
  onChange,
  error,
  hint,
  inputMode,
  placeholder,
  multiline = false,
  rows = 3,
}: {
  field: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  hint?: string | undefined;
  inputMode?: 'numeric' | 'text';
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
}) {
  const id = analysisFieldId(field);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const shared = {
    id,
    name: field,
    value,
    className: 'td-input',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy(hintId, errorId),
  } as const;
  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
      </label>
      {multiline ? (
        <textarea {...shared} rows={rows} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input
          {...shared}
          type="text"
          inputMode={inputMode}
          placeholder={placeholder}
          autoComplete="off"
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
  const id = analysisFieldId(field);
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
        onChange={(event) => onChange(event.target.value)}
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

function Choice({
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
  return (
    <label className="td-choice">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} />
      <span>
        <span className="td-choice-title">{title}</span>
        <span className="td-choice-body">{body}</span>
      </span>
    </label>
  );
}
