'use client';

import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { guardFormAction, isFrameworkControlError } from '../../lib/conversation-form';
import {
  parseAnswerForm,
  parseAskForm,
  questionUnconfirmed,
  readAnswerDraft,
  readAskDraft,
  taskQuestionPath,
  type AnswerDraft,
  type AskDraft,
  type Disposition,
  type QuestionAction,
  type QuestionActionState,
  type QuestionFieldError,
  type QuestionReadState,
} from '../../lib/task-question-form';
import { usePrehydrationDraft } from './usePrehydrationDraft';

/** The bound read action; the identity it checks comes from the mounted attempt or draft, never fresh props. */
export type ReadQuestionState = (expectedUsername: string) => Promise<QuestionReadState>;

type Snapshot = Parameters<Parameters<typeof usePrehydrationDraft>[0]>[0];
type Rejected<D> = Extract<QuestionActionState<D>, { status: 'rejected' }>;
type Parse = (data: FormData) => { ok: true } | { ok: false; errors: QuestionFieldError[] };
type Identified = { expectedUsername: string };

const DISPOSITIONS: { value: Disposition; label: string }[] = [
  { value: 'WAIT', label: 'Wait' },
  { value: 'CONTINUE', label: 'Continue' },
  { value: 'STOP', label: 'Stop' },
];
const DISPOSITION_LABEL: Record<Disposition, string> = {
  WAIT: 'Wait',
  CONTINUE: 'Continue',
  STOP: 'Stop',
};
const TITLE: Record<Rejected<unknown>['reason'], string> = {
  conflict: 'Conflict',
  unavailable: 'Unavailable',
  unconfirmed: 'Unconfirmed',
  invalid: 'Invalid',
};
const READ_FAILED = 'The saved record could not be loaded.';
const ANCHOR = 'outline-none scroll-mt-36 md:scroll-mt-20';

/**
 * Shared mechanics for the Ask and Answer forms.
 *
 * Three values live here. `draft` is what the person is typing, carrying the
 * revision, nonce and username the form was rendered with. Once a submission is
 * dispatched and comes back rejected (conflict, unavailable, unconfirmed or a
 * native invalid), that exact echoed attempt is `frozen` for the life of this
 * mount: the editable controls lock, hidden copies of the attempt carry it, and
 * Retry resubmits those copies unchanged. `current` is a separate in-place read
 * for display only; it never touches the attempt, its nonce, revision or
 * identity. A loaded read reporting `canSubmit` can re-offer exact Retry after an
 * unavailable or native-invalid outcome; that offer is withdrawn as soon as any
 * later dispatch is rejected, because a permission read never proves write
 * authority.
 *
 * `useActionState` receives the server action itself with a permalink so a
 * no-JavaScript post is answered with the echoed draft on this page; that
 * delivered state wins over newly generated props. With JavaScript the submit is
 * intercepted and the same action is called through `guardFormAction`, so a lost
 * response becomes an unconfirmed state carrying the submitted fields instead of
 * an unmount. A synchronous in-flight ref stops a second submit or reload in the
 * same event turn; it stays held after a fulfilled action while the redirect is
 * under way. A fulfilled action redirects; the form never claims success itself.
 */
function useQuestionForm<D extends Identified>({
  action,
  read,
  readDraft,
  parse,
  permalink,
  empty,
}: {
  action: QuestionAction<D>;
  read: ReadQuestionState;
  readDraft: (data: FormData) => D;
  parse: Parse;
  permalink: string;
  empty: D;
}) {
  const [delivered, formAction] = useActionState<QuestionActionState<D>, FormData>(
    action,
    { status: 'idle' },
    permalink,
  );
  const [response, setResponse] = useState<{
    state: QuestionActionState<D>;
    number: number;
  } | null>(null);
  const state = response ? response.state : delivered;
  // The first dispatched rejection freezes its attempt; nothing later in this mount unfreezes it.
  const frozenRef = useRef<D | null>(null);
  if (frozenRef.current === null && state.status === 'rejected') frozenRef.current = state.draft;
  const frozen = frozenRef.current;
  const isFrozen = useCallback(() => frozenRef.current !== null, []);

  const [draft, setDraft] = useState<D>(() => (state.status === 'idle' ? empty : state.draft));
  const [clientErrors, setClientErrors] = useState<QuestionFieldError[] | null>(null);
  const [current, setCurrent] = useState<QuestionReadState | null>(null);
  const [permissionRetry, setPermissionRetry] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [sending, startSend] = useTransition();
  const [reloading, startReload] = useTransition();
  const inFlight = useRef(false);
  const alertRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const guarded = useMemo(
    () =>
      guardFormAction<QuestionActionState<D>>(action, (_error, data) =>
        questionUnconfirmed(readDraft(data)),
      ),
    [action, readDraft],
  );
  const busy = sending || reloading;
  const errors = clientErrors ?? (state.status === 'invalid' ? state.errors : []);
  const rejected = state.status === 'rejected' ? state : null;
  const retryable =
    rejected !== null &&
    (rejected.reason === 'conflict' || rejected.reason === 'unconfirmed' || permissionRetry);
  // The identity this mount was rendered for. Fresh props never replace it.
  const identity = (frozen ?? draft).expectedUsername;

  useEffect(() => {
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (state.status !== 'idle' || clientErrors !== null) alertRef.current?.focus();
  }, [state, clientErrors]);
  useEffect(() => {
    if (current !== null) statusRef.current?.focus();
  }, [current]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current || busy) return;
    // Exactly what the form holds now: editable controls, or the hidden frozen copies.
    const data = new FormData(event.currentTarget);
    if (frozenRef.current === null) {
      const parsed = parse(data);
      if (!parsed.ok) {
        setClientErrors(parsed.errors);
        return;
      }
    }
    setClientErrors(null);
    const previous = state;
    inFlight.current = true;
    startSend(async () => {
      let release = true;
      try {
        const next = await guarded(previous, data);
        if (!next || typeof next !== 'object' || next.status === 'idle') {
          // Fulfilled: the redirect is under way. Hold the guard until this mount goes away.
          release = false;
          return;
        }
        setPermissionRetry(false);
        setResponse((last) => ({ state: next, number: (last?.number ?? 0) + 1 }));
      } catch (error) {
        if (isFrameworkControlError(error)) release = false;
        throw error;
      } finally {
        if (release) inFlight.current = false;
      }
    });
  };

  const onReload = () => {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    startReload(async () => {
      try {
        let result: QuestionReadState;
        try {
          result = await read(identity);
        } catch (error) {
          if (isFrameworkControlError(error)) throw error;
          result = { status: 'failed', message: READ_FAILED };
        }
        setCurrent(result);
        setPermissionRetry(result.status === 'loaded' && result.canSubmit);
      } finally {
        inFlight.current = false;
      }
    });
  };

  return {
    state,
    frozen,
    isFrozen,
    draft,
    setDraft,
    errors,
    rejected,
    retryable,
    busy,
    sending,
    reloading,
    hydrated,
    current,
    formAction,
    onSubmit,
    onReload,
    alertRef,
    statusRef,
  };
}

/* Shared pieces ------------------------------------------------------------- */

function QuestionText({ value }: { value: string }) {
  return <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</p>;
}

/** Single hidden copies of the frozen attempt, including nonce, revision and username. */
function HiddenAttempt({ attempt }: { attempt: object }) {
  return (
    <>
      {Object.entries(attempt).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
    </>
  );
}

function OutcomeAlert<D>({
  alertRef,
  prefix,
  errors,
  rejected,
  retryable,
  busy,
  sending,
  reloading,
  hydrated,
  onReload,
}: {
  alertRef: RefObject<HTMLDivElement | null>;
  prefix: string;
  errors: QuestionFieldError[];
  rejected: Rejected<D> | null;
  retryable: boolean;
  busy: boolean;
  sending: boolean;
  reloading: boolean;
  hydrated: boolean;
  onReload: () => void;
}) {
  return (
    <div ref={alertRef} role="alert" tabIndex={-1} className={`${ANCHOR} empty:hidden`}>
      {errors.length > 0 ? (
        <div className="td-notice" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">Invalid</p>
          <ul className="m-0 grid gap-1 pl-4">
            {errors.map((error) => (
              <li key={`${error.field}:${error.message}`}>
                <a href={`#${prefix}-${error.field}`}>{error.message}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : rejected ? (
        <div className="td-notice" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">{TITLE[rejected.reason]}</p>
          <p>{rejected.message}</p>
          {retryable || hydrated ? (
            <div className="td-form-actions mt-1">
              {retryable ? (
                <button type="submit" className="td-btn td-btn-sm" disabled={busy}>
                  {sending ? 'Retrying…' : 'Retry'}
                </button>
              ) : null}
              {/* Reload is an in-place read: it exists only once JavaScript has taken over. */}
              {hydrated ? (
                <button
                  type="button"
                  className="td-btn td-btn-sm"
                  disabled={busy}
                  onClick={onReload}
                >
                  {reloading ? 'Reloading…' : 'Reload'}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CurrentStatus({
  statusRef,
  current,
  render,
}: {
  statusRef: RefObject<HTMLDivElement | null>;
  current: QuestionReadState | null;
  render: (loaded: Extract<QuestionReadState, { status: 'loaded' }>) => ReactNode;
}) {
  return (
    <div ref={statusRef} role="status" tabIndex={-1} className={`${ANCHOR} empty:hidden`}>
      {current === null ? null : current.status === 'failed' ? (
        <div className="td-notice" data-tone="danger">
          <p>{current.message}</p>
        </div>
      ) : (
        <div className="td-notice grid gap-1" data-tone="accent">
          {render(current)}
        </div>
      )}
    </div>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="td-field">
      <label htmlFor={id} className="td-label">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="td-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function errorFor(errors: QuestionFieldError[], field: string): string | undefined {
  return errors.find((error) => error.field === field)?.message;
}

function Pending({ text, active }: { text: string; active: boolean }) {
  return (
    <span role="status" aria-live="polite" className="sr-only">
      {active ? text : ''}
    </span>
  );
}

/* Ask ------------------------------------------------------------------------ */

const ASK = 'ask';

export function AskQuestionForm({
  action,
  read,
  slug,
  taskId,
  taskRevision,
  nonce,
  expectedUsername,
  channels,
}: {
  action: QuestionAction<AskDraft>;
  read: ReadQuestionState;
  slug: string;
  taskId: string;
  taskRevision: number;
  nonce: string;
  expectedUsername: string;
  channels: { id: string; name: string }[];
}) {
  const empty = useMemo<AskDraft>(
    () => ({
      question: '',
      blockedWork: '',
      channelId: channels.length === 1 ? channels[0]!.id : '',
      contextUrl: '',
      expectedTaskRevision: String(taskRevision),
      nonce,
      expectedUsername,
    }),
    [channels, taskRevision, nonce, expectedUsername],
  );
  const parse = useCallback<Parse>((data) => parseAskForm(data, taskId), [taskId]);
  const f = useQuestionForm<AskDraft>({
    action,
    read,
    readDraft: readAskDraft,
    parse,
    permalink: taskQuestionPath(slug, taskId),
    empty,
  });
  const { frozen, draft, setDraft, isFrozen } = f;
  const formId = usePrehydrationDraft(
    useCallback(
      ({ controls }: Snapshot) => {
        if (isFrozen()) return;
        setDraft((c) => ({
          ...c,
          question: controls.get(`${ASK}-question`) ?? c.question,
          blockedWork: controls.get(`${ASK}-blockedWork`) ?? c.blockedWork,
          channelId: controls.get(`${ASK}-channelId`) ?? c.channelId,
          contextUrl: controls.get(`${ASK}-contextUrl`) ?? c.contextUrl,
        }));
      },
      [isFrozen, setDraft],
    ),
  );
  const locked = frozen !== null;
  const shown = frozen ?? draft;
  const set = (patch: Partial<AskDraft>) => setDraft((c) => ({ ...c, ...patch }));
  const invalid = (field: string) => (errorFor(f.errors, field) ? true : undefined);
  const describe = (field: string) =>
    errorFor(f.errors, field) ? `${ASK}-${field}-error` : undefined;
  const channelKnown = channels.some((channel) => channel.id === shown.channelId);

  return (
    <details className="td-details mt-4" open={f.state.status !== 'idle' || undefined}>
      <summary>Ask</summary>
      <div className="td-details-body">
        <form
          id={formId}
          action={f.formAction}
          onSubmit={f.onSubmit}
          noValidate
          className="td-form"
        >
          {locked ? (
            <HiddenAttempt attempt={frozen} />
          ) : (
            <>
              <input type="hidden" name="expectedTaskRevision" value={draft.expectedTaskRevision} />
              <input type="hidden" name="nonce" value={draft.nonce} />
              <input type="hidden" name="expectedUsername" value={draft.expectedUsername} />
            </>
          )}
          <OutcomeAlert
            alertRef={f.alertRef}
            prefix={ASK}
            errors={f.errors}
            rejected={f.rejected}
            retryable={f.retryable}
            busy={f.busy}
            sending={f.sending}
            reloading={f.reloading}
            hydrated={f.hydrated}
            onReload={f.onReload}
          />
          <CurrentStatus
            statusRef={f.statusRef}
            current={f.current}
            render={(loaded) => <p>Quest now rev {loaded.taskRevision}.</p>}
          />
          <fieldset disabled={f.busy || locked} className="td-fieldset">
            <legend className="sr-only">Question</legend>
            <Field id={`${ASK}-question`} label="Question" error={errorFor(f.errors, 'question')}>
              <textarea
                id={`${ASK}-question`}
                name={locked ? undefined : 'question'}
                className="td-input"
                rows={4}
                value={shown.question}
                readOnly={locked}
                aria-required
                aria-invalid={invalid('question')}
                aria-describedby={describe('question')}
                onChange={(event) => set({ question: event.target.value })}
              />
            </Field>
            <Field id={`${ASK}-blockedWork`} label="Work" error={errorFor(f.errors, 'blockedWork')}>
              <textarea
                id={`${ASK}-blockedWork`}
                name={locked ? undefined : 'blockedWork'}
                className="td-input"
                rows={3}
                value={shown.blockedWork}
                readOnly={locked}
                aria-required
                aria-invalid={invalid('blockedWork')}
                aria-describedby={describe('blockedWork')}
                onChange={(event) => set({ blockedWork: event.target.value })}
              />
            </Field>
            <Field id={`${ASK}-channelId`} label="Channel" error={errorFor(f.errors, 'channelId')}>
              <select
                id={`${ASK}-channelId`}
                name={locked ? undefined : 'channelId'}
                className="td-input"
                value={shown.channelId}
                aria-required
                aria-invalid={invalid('channelId')}
                aria-describedby={describe('channelId')}
                onChange={(event) => set({ channelId: event.target.value })}
              >
                {channels.length === 1 ? null : (
                  <option value="" disabled>
                    Channel
                  </option>
                )}
                {channelKnown || shown.channelId === '' ? null : (
                  <option value={shown.channelId}>Channel</option>
                )}
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    {channel.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              id={`${ASK}-contextUrl`}
              label="Context"
              error={errorFor(f.errors, 'contextUrl')}
            >
              <input
                id={`${ASK}-contextUrl`}
                name={locked ? undefined : 'contextUrl'}
                type="url"
                inputMode="url"
                className="td-input"
                value={shown.contextUrl}
                readOnly={locked}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={invalid('contextUrl')}
                aria-describedby={describe('contextUrl')}
                onChange={(event) => set({ contextUrl: event.target.value })}
              />
            </Field>
            <div className="td-form-actions">
              <button type="submit" className="td-btn td-btn-primary" disabled={f.busy || locked}>
                {f.sending && !locked ? 'Asking…' : 'Ask'}
              </button>
              <Pending text="Asking" active={f.sending} />
            </div>
          </fieldset>
        </form>
      </div>
    </details>
  );
}

/* Answer --------------------------------------------------------------------- */

const ANSWER = 'answer';

export function AnswerQuestionForm({
  action,
  read,
  slug,
  taskId,
  questionId,
  expectedDecisionRevision,
  nonce,
  expectedUsername,
  origin,
}: {
  action: QuestionAction<AnswerDraft>;
  read: ReadQuestionState;
  slug: string;
  taskId: string;
  questionId: string;
  expectedDecisionRevision: number;
  nonce: string;
  expectedUsername: string;
  /** Server-supplied app origin for the local pre-dispatch poll check; the server validates again. */
  origin: string;
}) {
  const empty = useMemo<AnswerDraft>(
    () => ({
      disposition: '',
      answer: '',
      poll: '',
      expectedDecisionRevision: String(expectedDecisionRevision),
      nonce,
      expectedUsername,
    }),
    [expectedDecisionRevision, nonce, expectedUsername],
  );
  const parse = useCallback<Parse>((data) => parseAnswerForm(data, slug, origin), [slug, origin]);
  const f = useQuestionForm<AnswerDraft>({
    action,
    read,
    readDraft: readAnswerDraft,
    parse,
    permalink: `${taskQuestionPath(slug, taskId)}?question=${encodeURIComponent(questionId)}`,
    empty,
  });
  const { frozen, draft, setDraft, isFrozen } = f;
  const formId = usePrehydrationDraft(
    useCallback(
      ({ data, controls }: Snapshot) => {
        if (isFrozen()) return;
        const disposition = data.get('disposition');
        setDraft((c) => ({
          ...c,
          disposition: typeof disposition === 'string' ? disposition : c.disposition,
          answer: controls.get(`${ANSWER}-answer`) ?? c.answer,
          poll: controls.get(`${ANSWER}-poll`) ?? c.poll,
        }));
      },
      [isFrozen, setDraft],
    ),
  );
  const locked = frozen !== null;
  const shown = frozen ?? draft;
  const set = (patch: Partial<AnswerDraft>) => setDraft((c) => ({ ...c, ...patch }));
  const invalid = (field: string) => (errorFor(f.errors, field) ? true : undefined);
  const describe = (field: string) =>
    errorFor(f.errors, field) ? `${ANSWER}-${field}-error` : undefined;
  const dispositionError = errorFor(f.errors, 'disposition');

  return (
    <form
      id={formId}
      action={f.formAction}
      onSubmit={f.onSubmit}
      noValidate
      className="td-form mt-3"
      aria-label="Answer"
    >
      {locked ? (
        <HiddenAttempt attempt={frozen} />
      ) : (
        <>
          <input
            type="hidden"
            name="expectedDecisionRevision"
            value={draft.expectedDecisionRevision}
          />
          <input type="hidden" name="nonce" value={draft.nonce} />
          <input type="hidden" name="expectedUsername" value={draft.expectedUsername} />
        </>
      )}
      <OutcomeAlert
        alertRef={f.alertRef}
        prefix={ANSWER}
        errors={f.errors}
        rejected={f.rejected}
        retryable={f.retryable}
        busy={f.busy}
        sending={f.sending}
        reloading={f.reloading}
        hydrated={f.hydrated}
        onReload={f.onReload}
      />
      <CurrentStatus
        statusRef={f.statusRef}
        current={f.current}
        render={(loaded) => (
          <>
            <p>Quest now rev {loaded.taskRevision}.</p>
            {loaded.question === null ? null : loaded.question.latest === null ? (
              <p>No answer yet.</p>
            ) : (
              <>
                <p>
                  Latest: {DISPOSITION_LABEL[loaded.question.latest.disposition]} ·{' '}
                  {loaded.question.latest.by} ·{' '}
                  <time dateTime={loaded.question.latest.atIso}>{loaded.question.latest.at}</time>
                </p>
                <QuestionText value={loaded.question.latest.answer} />
              </>
            )}
          </>
        )}
      />
      <fieldset disabled={f.busy || locked} className="td-fieldset">
        <legend className="sr-only">Answer</legend>
        <fieldset
          id={`${ANSWER}-disposition`}
          role="radiogroup"
          tabIndex={-1}
          className={`td-fieldset !gap-2 ${ANCHOR}`}
          aria-required
          aria-invalid={invalid('disposition')}
          aria-describedby={describe('disposition')}
        >
          <legend className="td-label !mb-1">Decision</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {DISPOSITIONS.map((item) => (
              <label
                key={item.value}
                htmlFor={`${ANSWER}-disposition-${item.value}`}
                className="inline-flex items-center gap-2"
              >
                <input
                  id={`${ANSWER}-disposition-${item.value}`}
                  type="radio"
                  name={locked ? undefined : 'disposition'}
                  value={item.value}
                  required
                  checked={shown.disposition === item.value}
                  onChange={() => {
                    if (!locked) set({ disposition: item.value });
                  }}
                />
                {item.label}
              </label>
            ))}
          </div>
          {dispositionError ? (
            <p id={`${ANSWER}-disposition-error`} className="td-error !mt-0">
              {dispositionError}
            </p>
          ) : null}
        </fieldset>
        <Field id={`${ANSWER}-answer`} label="Answer" error={errorFor(f.errors, 'answer')}>
          <textarea
            id={`${ANSWER}-answer`}
            name={locked ? undefined : 'answer'}
            className="td-input"
            rows={4}
            value={shown.answer}
            readOnly={locked}
            aria-required
            aria-invalid={invalid('answer')}
            aria-describedby={describe('answer')}
            onChange={(event) => set({ answer: event.target.value })}
          />
        </Field>
        <Field id={`${ANSWER}-poll`} label="Poll" error={errorFor(f.errors, 'poll')}>
          <input
            id={`${ANSWER}-poll`}
            name={locked ? undefined : 'poll'}
            type="text"
            inputMode="url"
            className="td-input"
            value={shown.poll}
            readOnly={locked}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid('poll')}
            aria-describedby={describe('poll')}
            onChange={(event) => set({ poll: event.target.value })}
          />
        </Field>
        <div className="td-form-actions">
          <button type="submit" className="td-btn td-btn-primary" disabled={f.busy || locked}>
            {f.sending && !locked ? 'Recording…' : 'Record'}
          </button>
          <Pending text="Recording" active={f.sending} />
        </div>
      </fieldset>
    </form>
  );
}
