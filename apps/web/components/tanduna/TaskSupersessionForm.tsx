'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { isFrameworkControlError } from '../../lib/conversation-form';
import {
  supersessionUncertain,
  type ReplacementPage,
  type ReplacementPlan,
  type SupersessionActions,
  type SupersessionResult,
  type SupersessionTaskView,
} from '../../lib/task-supersession-form';
import { roadmapPlanFragment } from '../../lib/published-task-plan-page';
import { ModelRequirementList } from './TaskModel';
import { TaskSupersessionNotice } from './TaskSupersessionNotice';

export function TaskSupersessionForm({
  slug,
  initialTask,
  initialPlans,
  initialPlanError = null,
  actions,
}: {
  slug: string;
  initialTask: SupersessionTaskView;
  initialPlans: ReplacementPage;
  initialPlanError?: string | null;
  actions: SupersessionActions;
}) {
  const router = useRouter();
  const [nativeState, formAction] = useActionState<SupersessionResult | null, FormData>(
    actions.submit,
    null,
  );
  const [localState, setLocalState] = useState<SupersessionResult | null | undefined>(undefined);
  const state = localState === undefined ? nativeState : localState;
  const initialValues = state && state.status !== 'saved' ? state.values : null;
  const [task, setTask] = useState(initialTask);
  const [expected, setExpected] = useState(initialValues?.expected ?? initialTask.expected);
  const [selected, setSelected] = useState<ReplacementPlan | null>(
    () =>
      initialPlans.plans.find((plan) => plan.id === initialValues?.replacementPublicationId) ??
      null,
  );
  const form = useRef<HTMLFormElement>(null);
  const [plans, setPlans] = useState(initialPlans);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failedCursor, setFailedCursor] = useState<string | null>(null);
  const [planError, setPlanError] = useState(initialPlanError);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [operation, setOperation] = useState<'save' | 'list' | 'reload'>('save');
  const notice = useRef<HTMLDivElement>(null);
  const taskHref = `/projects/${slug}/quests/${task.id}`;
  const saved = state?.status === 'saved' ? state.supersession : task.supersession;
  useEffect(() => {
    if (message || state || planError) notice.current?.focus();
  }, [message, state, planError]);
  // Native inputs may have changed before hydration. Keep them uncontrolled and
  // capture the browser's actual choice before replacing a page of radio options.
  const retainBrowserChoice = () => {
    const id = form.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value;
    const choice = plans.plans.find((plan) => plan.id === id);
    if (choice) setSelected(choice);
  };
  useEffect(() => {
    const id = form.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value;
    const choice = initialPlans.plans.find((plan) => plan.id === id);
    if (choice) setSelected(choice);
  }, [initialPlans]);
  const loadPlans = (requested: string | null) => {
    retainBrowserChoice();
    setOperation('list');
    startTransition(async () => {
      try {
        const result = await actions.list(requested);
        if (!result.ok) {
          setFailedCursor(requested);
          setPlanError(result.error);
          return;
        }
        setPlans(result.value);
        setCursor(result.value.reset ? null : requested);
        setPlanError(null);
        setMessage(
          result.value.reset
            ? 'The plan list changed. Showing newest published plans; your selection and reason are kept.'
            : 'Published plans loaded. Your selection and reason are kept.',
        );
      } catch (error) {
        if (isFrameworkControlError(error)) throw error;
        setFailedCursor(requested);
        setPlanError(
          'Published plans could not be loaded. Your selection and reason are kept. Try again.',
        );
      }
    });
  };
  const reload = () => {
    retainBrowserChoice();
    setOperation('reload');
    startTransition(async () => {
      try {
        const result = await actions.reload();
        if (!result.ok) {
          setMessage(result.error);
          return;
        }
        setTask(result.value);
        setExpected(result.value.expected);
        setLocalState(null);
        setMessage(
          result.value.supersession
            ? 'Saved supersession loaded.'
            : 'Saved quest reloaded. Compare its current instructions before continuing; your selection and reason are kept.',
        );
      } catch (error) {
        if (isFrameworkControlError(error)) throw error;
        setMessage(
          'The saved quest could not be loaded. Your selection and reason are kept. Try again.',
        );
      }
    });
  };
  return (
    <div className="mt-6 min-w-0">
      <div
        ref={notice}
        tabIndex={-1}
        role="status"
        className="mb-4 min-w-0 [overflow-wrap:anywhere]"
      >
        {state && state.status !== 'saved' ? (
          <p className="td-notice" role="alert">
            {state.message}
          </p>
        ) : null}
        {message ? <p className="td-notice">{message}</p> : null}
        {/* The list error points at the plan list, which is hidden while the task is ineligible. */}
        {planError && task.eligible ? (
          <p className="td-notice" role="alert">
            {planError}
          </p>
        ) : null}
      </div>
      {saved ? (
        <>
          <TaskSupersessionNotice slug={slug} supersession={saved} />
          <Link href={taskHref} className="td-btn !min-h-[44px]">
            Read preserved quest
          </Link>
        </>
      ) : (
        <>
          {!task.eligible ? (
            <p className="td-notice mb-4">
              This saved quest is no longer eligible. Supersession requires an unclaimed open legacy
              quest. Its instructions are still available.
            </p>
          ) : null}
          <p className="td-hint mb-3">
            Saved revision {task.revision} · {expected?.status ?? 'Closed'}
          </p>
          <p className="mb-4">
            <Link
              className="underline underline-offset-2"
              href={taskHref}
              target="_blank"
              rel="noreferrer"
            >
              Compare saved instructions in another tab
            </Link>
          </p>
          {expected?.modelRequirement ? (
            <details className="td-details mb-4">
              <summary>Saved model instructions</summary>
              <div className="td-details-body">
                <ModelRequirementList requirement={expected.modelRequirement} />
              </div>
            </details>
          ) : null}
          {/* Hidden, not removed, while the task is ineligible: the browser keeps the chosen plan and the
              typed reason, and they return as they were if a reload finds the task eligible again. */}
          <div hidden={!task.eligible}>
          <form
            ref={form}
            action={formAction}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              retainBrowserChoice();
              setOperation('save');
              setMessage(null);
              startTransition(async () => {
                try {
                  const result = await actions.submit(state, data);
                  setLocalState(result);
                  if (result.status === 'saved') router.refresh();
                } catch (error) {
                  if (isFrameworkControlError(error)) throw error;
                  setLocalState(supersessionUncertain(data));
                }
              });
            }}
            noValidate
            aria-busy={pending || undefined}
            className="td-form"
          >
            <input type="hidden" name="expected" value={JSON.stringify(expected)} />
            {selected && !plans.plans.some((plan) => plan.id === selected.id) ? (
              <input type="hidden" name="replacementPublicationId" value={selected.id} />
            ) : null}
            <fieldset disabled={pending || !task.eligible} className="grid min-w-0 gap-5">
              <legend className="td-label mb-3">Published replacement plan</legend>
              <p className="td-hint">
                Choose the published plan that replaces this quest. This closes the old quest for
                planning without marking it completed or reviewed.
              </p>
              {selected ? (
                <p className="td-notice min-w-0 [overflow-wrap:anywhere]">
                  Selected: <strong>{selected.title}</strong>
                </p>
              ) : (
                <p className="td-hint">No replacement selected.</p>
              )}
              {plans.plans.length ? (
                <div className="grid min-w-0 gap-3">
                  {plans.plans.map((plan) => (
                    <div
                      key={plan.id}
                      className="min-w-0 rounded-md border border-[var(--border-subtle)] p-3"
                    >
                      <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                        <input
                          type="radio"
                          name="replacementPublicationId"
                          value={plan.id}
                          defaultChecked={selected?.id === plan.id}
                          onChange={() => setSelected(plan)}
                          className="mt-1 shrink-0"
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <strong>{plan.title}</strong>
                          <span className="block td-hint">
                            Published {new Date(plan.publishedAt).toISOString().slice(0, 10)}
                          </span>
                        </span>
                      </label>
                      <Link
                        className="inline-block py-2 underline underline-offset-2"
                        href={`/projects/${slug}/roadmap?plans=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}#${roadmapPlanFragment(plan.id)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Read published plan
                      </Link>
                    </div>
                  ))}
                </div>
              ) : !planError ? (
                <p className="td-notice">
                  {cursor
                    ? 'No more published plans on this page. Return to newest plans.'
                    : 'No published plan can replace this quest. Close it from the quest page instead.'}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {plans.nextCursor ? (
                  <button
                    type="button"
                    className="td-btn !min-h-[44px]"
                    onClick={() => loadPlans(plans.nextCursor)}
                  >
                    Older plans
                  </button>
                ) : null}
                {cursor ? (
                  <button
                    type="button"
                    className="td-btn !min-h-[44px]"
                    onClick={() => loadPlans(null)}
                  >
                    Newest plans
                  </button>
                ) : null}
                <button
                  type="button"
                  className="td-btn td-btn-ghost !min-h-[44px]"
                  onClick={() => loadPlans(planError ? failedCursor : cursor)}
                >
                  {pending && operation === 'list'
                    ? 'Loading plans…'
                    : planError
                      ? 'Retry loading plans'
                      : 'Reload plans'}
                </button>
              </div>
              <div className="grid gap-2">
                <label className="td-label" htmlFor="supersession-reason">
                  Reason
                </label>
                <textarea
                  id="supersession-reason"
                  name="reason"
                  rows={5}
                  className="td-input w-full"
                  defaultValue={initialValues?.reason ?? ''}
                />
                <p className="td-hint">
                  Explain why this published plan replaces the old quest. The reason remains with its
                  preserved instructions.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button type="submit" className="td-btn td-btn-primary !min-h-[44px]">
                  {pending && operation === 'save' ? 'Saving…' : 'Mark superseded'}
                </button>
                <Link href={taskHref} className="td-btn td-btn-ghost !min-h-[44px]">
                  Cancel
                </Link>
              </div>
            </fieldset>
          </form>
          </div>
          <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              disabled={pending}
              onClick={reload}
              className="td-btn !min-h-[44px]"
            >
              {pending && operation === 'reload' ? 'Loading saved quest…' : 'Reload saved quest'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
