'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import {
  effortsFrom,
  REQUIREMENT_SKILLS_MAX,
  requirementsUncertain,
  SKILL_KEYS,
  type RequirementsField,
  type RequirementsFormAction,
  type RequirementsFormState,
  type RequirementsFormValues,
  type RequirementsSkillValues,
} from '../../lib/task-requirements-form';
import { SubmitButton } from './SubmitButton';

type ResponseState = RequirementsFormState & { responseNumber: number };
type ListKey = 'manualSteps' | 'manualEvidence' | 'acceptanceWorkflow';

/** What the quest already saves; shown read-only because the plan copies it. */
export type RequirementsSavedFacts = {
  repository: string | null;
  baseSha: string | null;
  deliverableKind: string | null;
  commands: string[];
  models: { provider: string; model: string; minEffort: string | null }[];
  /** Saved model choices the controls cannot show (set through MCP); kept unless replaced. */
  keptModels: string[] | null;
};

const SKILL_FIELDS: { key: keyof RequirementsSkillValues; label: string; mono: boolean }[] = [
  { key: 'name', label: 'Name', mono: false },
  { key: 'repositoryUrl', label: 'Repository URL', mono: true },
  { key: 'commitSha', label: 'Commit', mono: true },
  { key: 'path', label: 'File path', mono: true },
  { key: 'downloadUrl', label: 'Download URL', mono: true },
];

function ReadOnly({ label, value, missing, editHref }: { label: string; value: string | null; missing: string; editHref: string }) {
  return (
    <div className="grid gap-1">
      <p className="td-label">{label}</p>
      {value ? (
        <p className="break-all font-mono text-[13px]">{value}</p>
      ) : (
        <p className="td-hint !mt-0">
          {missing} <Link className="td-link" href={editHref}>Edit quest</Link>
        </p>
      )}
    </div>
  );
}

export function TaskRequirementsForm({
  action,
  slug,
  taskId,
  initialValues,
  saved,
}: {
  action: RequirementsFormAction;
  slug: string;
  taskId: string;
  initialValues: RequirementsFormValues;
  saved: RequirementsSavedFacts;
}) {
  const guarded = useMemo(() => guardFormAction(action, () => requirementsUncertain()), [action]);
  const recoverable = useMemo(
    () =>
      async (previous: ResponseState, data: FormData): Promise<ResponseState> => ({
        ...(await guarded(previous, data)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  const [state, formAction, pending] = useActionState<ResponseState, FormData>(recoverable, {
    status: 'idle',
    responseNumber: 0,
  });
  const [values, setValues] = useState(initialValues);
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== 'idle') summary.current?.focus();
  }, [state]);
  const errorField: RequirementsField | undefined = state.status === 'idle' ? undefined : state.field;
  const taskPath = `/projects/${slug}/quests/${taskId}`;
  const editHref = `${taskPath}/edit`;
  const set = <K extends keyof RequirementsFormValues>(key: K, value: RequirementsFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  /** Any change to a model control replaces the saved model choices with what the controls show. */
  const setModel = <K extends 'efforts' | 'recommended' | 'fallback'>(key: K, value: RequirementsFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value, modelsTouched: '1' }));
  const [replacingModels, setReplacingModels] = useState(false);
  const showModelControls = saved.keptModels === null || replacingModels;
  const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
  const invalid = (field: RequirementsField) => (errorField === field ? true : undefined);

  const list = (key: ListKey, legend: string, item: string, hint: string) => {
    const id = `requirements-${key}`;
    const field: RequirementsField = key === 'acceptanceWorkflow' ? 'acceptanceWorkflow' : 'manual';
    return (
      <fieldset id={id} tabIndex={-1} className="grid min-w-0 gap-3" aria-describedby={`${id}-hint`}>
        <legend className="td-label td-label-group">{legend}</legend>
        <p id={`${id}-hint`} className="td-hint !mt-0">{hint}</p>
        {values[key].map((entry, index) => (
          <div key={index} className="grid min-w-0 gap-2">
            <label className="td-label" htmlFor={`${id}-${index}`}>{item} {index + 1}</label>
            <textarea
              id={`${id}-${index}`}
              name={key}
              rows={2}
              value={entry}
              className="td-input w-full"
              aria-invalid={invalid(field)}
              onChange={(event) => {
                const text = event.currentTarget.value;
                set(key, values[key].map((current, position) => (position === index ? text : current)));
              }}
            />
            <button
              type="button"
              className="td-btn td-btn-sm justify-self-start"
              aria-label={`Remove ${item.toLowerCase()} ${index + 1}`}
              onClick={() => {
                set(key, values[key].filter((_, position) => position !== index));
                focusLater(`${id}-add`);
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          id={`${id}-add`}
          type="button"
          className="td-btn td-btn-sm justify-self-start"
          onClick={() => {
            const index = values[key].length;
            set(key, [...values[key], '']);
            focusLater(`${id}-${index}`);
          }}
        >
          Add {item.toLowerCase()}
        </button>
      </fieldset>
    );
  };

  return (
    <form key={state.responseNumber} action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="expectedRevision" value={values.expectedRevision} />
      <input type="hidden" name="modelsShown" value={values.modelsShown} />
      <input type="hidden" name="modelsTouched" value={values.modelsTouched} />
      {state.status !== 'idle' ? (
        <div ref={summary} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p>{state.message}</p>
          {state.field ? <p><a href={`#requirements-${state.field}`}>Go to the field</a></p> : null}
          <a href={taskPath} target="_blank" rel="noreferrer">Check saved quest in another tab</a>
        </div>
      ) : null}
      <fieldset disabled={pending} className="grid min-w-0 gap-8">
        <legend className="sr-only">Planning requirements</legend>

        <section aria-labelledby="requirements-repository-title" className="grid min-w-0 gap-4">
          <h2 id="requirements-repository-title" className="td-legend border-t border-[var(--border-subtle)] pt-5 !text-[var(--text-primary)]">Starting point</h2>
          <div className="grid gap-1">
            <p className="td-label">Repository</p>
            {saved.repository ? (
              <p className="break-all font-mono text-[13px]">{saved.repository}</p>
            ) : (
              <p className="td-hint !mt-0">
                No repository saved on this quest. Set it with <code>tanduna.quests.update</code> (fields.repositoryId) through MCP.
              </p>
            )}
          </div>
          <ReadOnly label="Base commit" value={saved.baseSha} missing="No base commit saved on this quest." editHref={editHref} />
          {saved.repository ? <div className="grid gap-2">
            <label htmlFor="requirements-baseBranch" className="td-label">Base branch</label>
            <p id="requirements-baseBranch-hint" className="td-hint !mt-0">The branch that holds the base commit, for example main.</p>
            <input
              id="requirements-baseBranch"
              name="baseBranch"
              value={values.baseBranch}
              maxLength={255}
              autoComplete="off"
              spellCheck={false}
              className="td-input w-full font-mono"
              aria-invalid={invalid('baseBranch')}
              aria-describedby="requirements-baseBranch-hint"
              onChange={(event) => set('baseBranch', event.currentTarget.value)}
            />
          </div> : null}
        </section>

        <section id="requirements-models" tabIndex={-1} aria-labelledby="requirements-models-title" className="grid min-w-0 gap-4">
          <h2 id="requirements-models-title" className="td-legend border-t border-[var(--border-subtle)] pt-5 !text-[var(--text-primary)]">Models</h2>
          {saved.models.length === 0 ? (
            <p className="td-hint !mt-0">
              No permitted models saved. Add them under Model instructions on the{' '}
              <Link className="td-link" href={taskPath}>quest page</Link> first.
            </p>
          ) : !showModelControls ? (
            <>
              <p className="td-hint !mt-0">These saved choices do not fit one effort per permitted model, so they are kept as they are.</p>
              <ul className="grid gap-1">
                {(saved.keptModels ?? []).map((line) => (
                  <li key={line} className="break-all font-mono text-[13px]">{line}</li>
                ))}
              </ul>
              <button
                type="button"
                className="td-btn td-btn-sm justify-self-start"
                onClick={() => {
                  setReplacingModels(true);
                  setValues((current) => ({ ...current, modelsTouched: '1' }));
                  focusLater('requirements-effort-0');
                }}
              >
                Replace with the permitted models
              </button>
            </>
          ) : (
            <>
              <p className="td-hint !mt-0">The models this quest permits. Choose the effort each runs at, then the one to start with.</p>
              {saved.models.map((item, index) => (
                <div key={`${item.provider}/${item.model}`} className="grid gap-2">
                  <label htmlFor={`requirements-effort-${index}`} className="td-label">
                    <span className="font-mono">{item.model}</span> effort
                  </label>
                  <select
                    id={`requirements-effort-${index}`}
                    name="effort"
                    value={values.efforts[index] ?? ''}
                    className="td-input w-full sm:w-56"
                    aria-invalid={invalid('models')}
                    onChange={(event) => {
                      const effort = event.currentTarget.value;
                      setModel('efforts', values.efforts.map((current, position) => (position === index ? effort : current)));
                    }}
                  >
                    {effortsFrom(item.minEffort as Parameters<typeof effortsFrom>[0]).map((effort) => (
                      <option key={effort} value={effort}>{effort}</option>
                    ))}
                  </select>
                </div>
              ))}
              {(['recommended', 'fallback'] as const).map((key) => (
                <div key={key} className="grid gap-2">
                  <label htmlFor={`requirements-${key}`} className="td-label">{key === 'recommended' ? 'Recommended model' : 'Fallback model'}</label>
                  <select
                    id={`requirements-${key}`}
                    name={key}
                    value={values[key]}
                    className="td-input w-full sm:w-72"
                    aria-invalid={invalid('models')}
                    onChange={(event) => setModel(key, event.currentTarget.value)}
                  >
                    <option value="">{key === 'recommended' ? 'Not chosen' : 'No fallback'}</option>
                    {saved.models.map((item, index) => (
                      <option key={index} value={String(index)}>{item.model}</option>
                    ))}
                  </select>
                </div>
              ))}
            </>
          )}
        </section>

        <section aria-labelledby="requirements-deliverable-title" className="grid min-w-0 gap-4">
          <h2 id="requirements-deliverable-title" className="td-legend border-t border-[var(--border-subtle)] pt-5 !text-[var(--text-primary)]">Deliverable</h2>
          <ReadOnly label="Kind" value={saved.deliverableKind} missing="No deliverable kind saved on this quest." editHref={editHref} />
          <div className="grid gap-2">
            <label htmlFor="requirements-deliverableDescription" className="td-label">What the contributor hands in</label>
            <textarea
              id="requirements-deliverableDescription"
              name="deliverableDescription"
              rows={3}
              value={values.deliverableDescription}
              maxLength={4000}
              className="td-input w-full"
              aria-invalid={invalid('deliverableDescription')}
              onChange={(event) => set('deliverableDescription', event.currentTarget.value)}
            />
          </div>
        </section>

        <section aria-labelledby="requirements-checks-title" className="grid min-w-0 gap-5">
          <h2 id="requirements-checks-title" className="td-legend border-t border-[var(--border-subtle)] pt-5 !text-[var(--text-primary)]">Checks</h2>
          <div className="grid gap-1">
            <p className="td-label">Proof commands</p>
            {saved.commands.length ? (
              <ol className="grid gap-1">
                {saved.commands.map((command, index) => (
                  <li key={index} className="break-all font-mono text-[13px]">{command}</li>
                ))}
              </ol>
            ) : (
              <p className="td-hint !mt-0">
                No proof commands saved on this quest. <Link className="td-link" href={editHref}>Edit quest</Link>
              </p>
            )}
          </div>
          {/* A reason is only for a quest without commands; a reason saved alongside commands stays visible so it can be cleared. */}
          {saved.commands.length === 0 || initialValues.automatedNotApplicable.trim() ? (
            <div id="requirements-automated" tabIndex={-1} className="grid gap-2">
              <label htmlFor="requirements-automatedNotApplicable" className="td-label">Why no proof command applies</label>
              <p id="requirements-automatedNotApplicable-hint" className="td-hint !mt-0">Only when the quest has no commands.</p>
              <textarea
                id="requirements-automatedNotApplicable"
                name="automatedNotApplicable"
                rows={2}
                value={values.automatedNotApplicable}
                maxLength={2000}
                className="td-input w-full"
                aria-invalid={invalid('automated')}
                aria-describedby="requirements-automatedNotApplicable-hint"
                onChange={(event) => set('automatedNotApplicable', event.currentTarget.value)}
              />
            </div>
          ) : null}
          <div id="requirements-manual" tabIndex={-1} className="grid min-w-0 gap-5">
            {list('manualSteps', 'Manual checks', 'Manual check', 'Steps a person runs by hand, in order.')}
            {list('manualEvidence', 'Evidence', 'Evidence item', 'What the contributor attaches for the manual checks.')}
            <div className="grid gap-2">
              <label htmlFor="requirements-manualNotApplicable" className="td-label">Why manual checks do not apply</label>
              <p id="requirements-manualNotApplicable-hint" className="td-hint !mt-0">Only when there are no manual checks.</p>
              <textarea
                id="requirements-manualNotApplicable"
                name="manualNotApplicable"
                rows={2}
                value={values.manualNotApplicable}
                maxLength={2000}
                className="td-input w-full"
                aria-invalid={invalid('manual')}
                aria-describedby="requirements-manualNotApplicable-hint"
                onChange={(event) => set('manualNotApplicable', event.currentTarget.value)}
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="requirements-acceptance-title" className="grid min-w-0 gap-4">
          <h2 id="requirements-acceptance-title" className="td-legend border-t border-[var(--border-subtle)] pt-5 !text-[var(--text-primary)]">Acceptance</h2>
          {list('acceptanceWorkflow', 'Acceptance steps', 'Acceptance step', 'From the contributor’s evidence to the maintainer’s merge, in order.')}
        </section>

        <section id="requirements-skills" tabIndex={-1} aria-labelledby="requirements-skills-title" className="grid min-w-0 gap-4">
          <h2 id="requirements-skills-title" className="td-legend border-t border-[var(--border-subtle)] pt-5 !text-[var(--text-primary)]">Skills</h2>
          <p className="td-hint !mt-0">Optional. Agent skills the work needs, each pinned to a public commit.</p>
          {values.skills.map((skill, index) => (
            <fieldset key={index} className="td-box grid min-w-0 gap-3">
              <legend className="td-label px-1">Skill {index + 1}</legend>
              {SKILL_FIELDS.map(({ key, label, mono }) => (
                <div key={key} className="grid gap-1">
                  <label htmlFor={`requirements-skill-${index}-${key}`} className="td-label">{label}</label>
                  <input
                    id={`requirements-skill-${index}-${key}`}
                    name={`skill.${key}`}
                    value={skill[key]}
                    autoComplete="off"
                    spellCheck={false}
                    className={`td-input w-full${mono ? ' font-mono' : ''}`}
                    aria-invalid={invalid('skills')}
                    onChange={(event) => {
                      const text = event.currentTarget.value;
                      set('skills', values.skills.map((row, position) => (position === index ? { ...row, [key]: text } : row)));
                    }}
                  />
                </div>
              ))}
              <button
                type="button"
                className="td-btn td-btn-sm justify-self-start"
                aria-label={`Remove skill ${index + 1}`}
                onClick={() => {
                  set('skills', values.skills.filter((_, position) => position !== index));
                  focusLater('requirements-skill-add');
                }}
              >
                Remove
              </button>
            </fieldset>
          ))}
          <button
            id="requirements-skill-add"
            type="button"
            className="td-btn td-btn-sm justify-self-start"
            disabled={values.skills.length >= REQUIREMENT_SKILLS_MAX}
            onClick={() => {
              const index = values.skills.length;
              set('skills', [...values.skills, Object.fromEntries(SKILL_KEYS.map((key) => [key, ''])) as RequirementsSkillValues]);
              focusLater(`requirements-skill-${index}-name`);
            }}
          >
            Add skill
          </button>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingLabel="Saving requirements…">Save requirements</SubmitButton>
          <Link href={taskPath} className="td-btn td-btn-ghost">Cancel</Link>
        </div>
      </fieldset>
    </form>
  );
}
