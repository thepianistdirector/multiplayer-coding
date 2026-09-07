'use client';

import { usePrehydrationDraft } from './usePrehydrationDraft';

import {
  startTransition,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useFormStatus } from 'react-dom';
import { guardFormAction, isFrameworkControlError } from '../../lib/conversation-form';
import {
  ORGANIZATION_RELOAD_FAILED,
  confirmationStale,
  diffOrganization,
  fieldId,
  mergeReloadedOrganization,
  transportRejection,
  validateOrganizationForm,
  websiteFromInput,
  type OrganizationActionState,
  type OrganizationField,
  type OrganizationFieldError,
  type OrganizationFormValues,
  type OrganizationLimits,
  type OrganizationReadState,
  type OrganizationRejection,
} from '../../lib/organization-settings-form';

type SaveAction = (
  state: OrganizationActionState,
  formData: FormData,
) => Promise<OrganizationActionState>;
type ReadAction = (slug: string) => Promise<OrganizationReadState>;
type ClientState = OrganizationActionState & { responseNumber: number };
/** A `confirmation` notice describes the saved baseline and is hidden once the draft differs from it. */
type Notice = {
  tone: 'success' | 'accent' | 'danger';
  title: string;
  body?: string;
  confirmation?: true;
};

const STATUS_ID = 'organization-status';
const ALERT_ID = 'organization-alert';

const REJECTION_TITLE: Record<OrganizationRejection, string> = {
  conflict: 'Conflict',
  invalid: 'Invalid',
  forbidden: 'Failed',
  unconfirmed: 'Unconfirmed',
};

/**
 * Organization settings on the `updateOrganizationDetails` contract.
 *
 * Two copies of the values live here: `baseline`, the saved organization as loaded
 * or last confirmed, and `draft`, what the person typed. A save sends both; the
 * action patches exactly the dirty fields with their baseline values as `expected`.
 * Only a `saved` answer, carrying the organization the server returned, replaces
 * the baseline. Every other answer keeps the draft and moves focus to the alert.
 *
 * After a conflict or an unconfirmed call, Reload reads the saved organization and
 * compares: edited fields that already match were saved; the rest stay as typed
 * over the fresh baseline, and the person decides whether to Save again. While a
 * save or reload is in flight the fields, Save and Reload are disabled, and a
 * synchronous lock refuses a second activation before React has re-rendered, so a
 * double click cannot start two saves or a reload during a save.
 */
export function OrganizationSettingsForm({
  action,
  reload,
  slug,
  initial,
  limits,
}: {
  action: SaveAction;
  reload: ReadAction;
  slug: string;
  initial: OrganizationFormValues;
  limits: OrganizationLimits;
}) {
  const [baseline, setBaseline] = useState<OrganizationFormValues>(initial);
  const [draft, setDraft] = useState<OrganizationFormValues>(initial);
  const formId = usePrehydrationDraft(({ data }) => setDraft((current) => ({
    ...current, name: String(data.get('name') ?? current.name), description: String(data.get('description') ?? current.description), websiteUrl: websiteFromInput(String(data.get('websiteUrl') ?? current.websiteUrl ?? '')),
  })));
  // Fields a reload kept as typed over a fresh baseline; they compare exactly until the next confirmed save.
  const [exact, setExact] = useState<OrganizationField[]>([]);
  const [clientErrors, setClientErrors] = useState<OrganizationFieldError[] | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [resolvedResponse, setResolvedResponse] = useState(0);
  const [reloading, startReload] = useTransition();

  const guarded = useMemo(
    () => guardFormAction<OrganizationActionState>(action, () => transportRejection()),
    [action],
  );
  const numbered = useMemo(
    () =>
      async (previous: ClientState, formData: FormData): Promise<ClientState> => ({
        ...(await guarded(previous, formData)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  // `saving` is the action's own pending flag: true from submit until its answer lands.
  const [state, formAction, saving] = useActionState<ClientState, FormData>(numbered, {
    status: 'idle',
    responseNumber: 0,
  });

  const busy = saving || reloading;
  // Set synchronously when an operation starts; React state alone lags one render behind.
  const lock = useRef(false);
  useEffect(() => {
    if (!busy) lock.current = false;
  }, [busy]);

  const handledResponse = useRef(0);
  const focusQueue = useRef<string[] | null>(null);
  const requestFocus = (ids: string[]) => {
    focusQueue.current = ids;
  };

  useEffect(() => {
    const ids = focusQueue.current;
    if (!ids) return;
    focusQueue.current = null;
    for (const id of ids) {
      const node = document.getElementById(id);
      if (node instanceof HTMLElement) {
        node.focus();
        return;
      }
    }
  });

  // One handling per action response: adopt a confirmed save, otherwise keep the draft and speak.
  useEffect(() => {
    if (state.responseNumber === 0 || handledResponse.current === state.responseNumber) return;
    handledResponse.current = state.responseNumber;
    setClientErrors(null);
    setNotice(null);
    if (state.status === 'saved') {
      setBaseline(state.organization);
      setDraft(state.organization);
      setExact([]);
    }
    document
      .getElementById(
        state.status === 'saved' || state.status === 'unchanged' ? STATUS_ID : ALERT_ID,
      )
      ?.focus();
  }, [state]);

  // A previous answer is closed by Reload or superseded while a new save runs; it must not offer a stale Reload.
  const responseOpen = state.responseNumber !== resolvedResponse && !saving;
  const errors = clientErrors ?? (responseOpen && state.status === 'invalid' ? state.errors : []);
  const rejected =
    clientErrors === null && responseOpen && state.status === 'rejected' ? state : null;
  const errorFor = (target: string): string | undefined =>
    errors.find((error) => error.target === target)?.message;
  const dirty = diffOrganization(baseline, draft, exact).dirty;
  // Saved and Unchanged speak about the baseline; once the draft moves away from it they are about an earlier draft.
  const confirmed = !confirmationStale(baseline, draft, exact);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (busy || lock.current) {
      event.preventDefault();
      return;
    }
    // Only what changed is checked, as the server checks only what the patch writes; an
    // untouched legacy name or description outside today's limits is neither reported nor sent.
    if (dirty.length === 0) {
      event.preventDefault();
      setClientErrors(null);
      setNotice({ tone: 'accent', title: 'Unchanged', confirmation: true });
      requestFocus([STATUS_ID]);
      return;
    }
    const problems = validateOrganizationForm(draft, limits, dirty);
    if (problems.length > 0) {
      event.preventDefault();
      setClientErrors(problems);
      setNotice(null);
      requestFocus([ALERT_ID]);
      return;
    }
    lock.current = true;
    setClientErrors(null);
    setNotice(null);
  };

  const onReload = () => {
    if (busy || lock.current) return;
    lock.current = true;
    startReload(async () => {
      let result: OrganizationReadState;
      try {
        result = await reload(slug);
      } catch (error) {
        if (isFrameworkControlError(error)) throw error;
        result = { status: 'failed', message: ORGANIZATION_RELOAD_FAILED };
      }
      startTransition(() => {
        if (result.status === 'failed') {
          setNotice({ tone: 'danger', title: 'Failed', body: result.message });
          requestFocus([ALERT_ID]);
          return;
        }
        const merged = mergeReloadedOrganization(baseline, draft, result.organization, exact);
        setBaseline(merged.baseline);
        setDraft(merged.draft);
        setExact(merged.kept);
        setClientErrors(null);
        setResolvedResponse(state.responseNumber);
        setNotice(
          merged.persisted
            ? { tone: 'success', title: 'Saved', confirmation: true }
            : merged.kept.length > 0
              ? {
                  tone: 'accent',
                  title: 'Reloaded',
                  body: 'Your edits are kept. Review them, then Save.',
                }
              : { tone: 'accent', title: 'Reloaded' },
        );
        requestFocus([STATUS_ID]);
      });
    });
  };

  const nameError = errorFor(fieldId('name'));
  const descriptionError = errorFor(fieldId('description'));
  const websiteError = errorFor(fieldId('websiteUrl'));

  return (
    <form id={formId} action={formAction} onSubmit={onSubmit} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="baseline" value={JSON.stringify(baseline)} />
      <input type="hidden" name="edited" value={JSON.stringify(exact)} />

      <div id={ALERT_ID} role="alert" tabIndex={-1} className="outline-none empty:hidden">
        {errors.length > 0 ? (
          <div className="td-notice" data-tone="danger">
            <p className="font-medium text-[var(--text-primary)]">Invalid</p>
            <ul className="m-0 grid gap-1 pl-4">
              {errors.map((error) => (
                <li key={`${error.target}:${error.message}`}>
                  <a href={`#${error.target}`}>{error.message}</a>
                </li>
              ))}
            </ul>
          </div>
        ) : rejected ? (
          <div className="td-notice" data-tone="danger">
            {/* A failed reload speaks in place of the rejection it was answering; Reload stays offered. */}
            {notice && notice.tone === 'danger' ? (
              <>
                <p className="font-medium text-[var(--text-primary)]">{notice.title}</p>
                {notice.body ? <p>{notice.body}</p> : null}
              </>
            ) : (
              <>
                <p className="font-medium text-[var(--text-primary)]">
                  {REJECTION_TITLE[rejected.reason]}
                </p>
                <p>{rejected.message}</p>
              </>
            )}
            {rejected.reason === 'conflict' || rejected.reason === 'unconfirmed' ? (
              <div className="td-form-actions mt-1">
                <button
                  type="button"
                  className="td-btn td-btn-sm"
                  disabled={busy}
                  onClick={onReload}
                >
                  {reloading ? 'Reloading…' : 'Reload'}
                </button>
              </div>
            ) : null}
          </div>
        ) : notice && notice.tone === 'danger' ? (
          <NoticeBlock notice={notice} />
        ) : null}
      </div>

      <div id={STATUS_ID} role="status" tabIndex={-1} className="outline-none empty:hidden">
        {clientErrors === null && responseOpen && confirmed && state.status === 'saved' ? (
          <div className="td-notice" data-tone="success">
            <p className="font-medium text-[var(--text-primary)]">Saved</p>
          </div>
        ) : clientErrors === null && responseOpen && confirmed && state.status === 'unchanged' ? (
          <div className="td-notice" data-tone="accent">
            <p className="font-medium text-[var(--text-primary)]">Unchanged</p>
          </div>
        ) : notice && notice.tone !== 'danger' && (!notice.confirmation || confirmed) ? (
          <NoticeBlock notice={notice} />
        ) : null}
      </div>

      <Fields disabled={busy}>
        <div className="td-field">
          <label htmlFor="organization-slug" className="td-label">
            Slug
          </label>
          <input
            id="organization-slug"
            type="text"
            className="td-input font-mono text-[13px]"
            value={slug}
            readOnly
          />
        </div>

        <div className="td-field">
          <label htmlFor={fieldId('name')} className="td-label">
            Name
          </label>
          <input
            id={fieldId('name')}
            name="name"
            type="text"
            className="td-input"
            value={draft.name}
            maxLength={limits.name}
            autoComplete="organization"
            aria-required
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${fieldId('name')}-error` : undefined}
            onChange={(event) => {
              const name = event.target.value;
              setDraft((current) => ({ ...current, name }));
            }}
          />
          {nameError ? (
            <p id={`${fieldId('name')}-error`} className="td-error">
              {nameError}
            </p>
          ) : null}
        </div>

        <div className="td-field">
          <label htmlFor={fieldId('description')} className="td-label">
            Description
          </label>
          <textarea
            id={fieldId('description')}
            name="description"
            className="td-input"
            rows={6}
            value={draft.description}
            maxLength={limits.description}
            aria-invalid={descriptionError ? true : undefined}
            aria-describedby={descriptionError ? `${fieldId('description')}-error` : undefined}
            onChange={(event) => {
              const description = event.target.value;
              setDraft((current) => ({ ...current, description }));
            }}
          />
          {descriptionError ? (
            <p id={`${fieldId('description')}-error`} className="td-error">
              {descriptionError}
            </p>
          ) : null}
        </div>

        <div className="td-field">
          <label htmlFor={fieldId('websiteUrl')} className="td-label">
            Website
          </label>
          <input
            id={fieldId('websiteUrl')}
            name="websiteUrl"
            type="url"
            inputMode="url"
            className="td-input font-mono text-[13px]"
            value={draft.websiteUrl ?? ''}
            maxLength={limits.websiteUrl}
            autoComplete="url"
            spellCheck={false}
            aria-invalid={websiteError ? true : undefined}
            aria-describedby={websiteError ? `${fieldId('websiteUrl')}-error` : undefined}
            onChange={(event) => {
              const websiteUrl = websiteFromInput(event.target.value);
              setDraft((current) => ({ ...current, websiteUrl }));
            }}
          />
          {websiteError ? (
            <p id={`${fieldId('websiteUrl')}-error`} className="td-error">
              {websiteError}
            </p>
          ) : null}
        </div>

        <div className="td-form-actions">
          <SaveButton disabled={busy} />
        </div>
      </Fields>
    </form>
  );
}

/* Form primitives ----------------------------------------------------------- */

function NoticeBlock({ notice }: { notice: Notice }) {
  return (
    <div className="td-notice" data-tone={notice.tone}>
      <p className="font-medium text-[var(--text-primary)]">{notice.title}</p>
      {notice.body ? <p>{notice.body}</p> : null}
    </div>
  );
}

/** Every field disables while its own form is in flight or a reload runs, so typed values cannot change mid-request. */
function Fields({ disabled, children }: { disabled: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <fieldset disabled={disabled || pending} className="td-fieldset !gap-6">
      <legend className="sr-only">Settings</legend>
      {children}
    </fieldset>
  );
}

function SaveButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button type="submit" className="td-btn td-btn-primary" disabled={disabled || pending}>
        {pending ? 'Saving…' : 'Save'}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? 'Saving' : ''}
      </span>
    </>
  );
}
