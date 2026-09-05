'use client';

/**
 * Explicit AI poll-analysis request panel and generated review-draft display (T044).
 *
 * The only network activity is one POST to the sibling `analysis/draft` route when
 * a person activates the generate control. Nothing runs on mount, on remount, on
 * the manual form's validation or failures, or in the background. One request is
 * in flight at a time and the person can cancel it through its AbortController.
 *
 * The response stays local until discarded or replaced. A supplied review panel may
 * explicitly transfer selected analysis into the manual editor; only its separate
 * Save analysis action writes the proposal.
 */

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { PollTokenEstimate } from '@multiplayer/domain';
import type { AnalyzedPollOption, PollAnalysisDraft } from '@multiplayer/server';
import type {
  PollAnalysisDraftProvenance,
  PollAnalysisDraftResult,
} from '../../lib/poll-analysis-draft';
import { Icon } from './Icon';
import { Tag } from './Tag';
import styles from './PollAnalysisRequest.module.css';

/* Types --------------------------------------------------------------------- */

type ReadyOutcome = Extract<PollAnalysisDraftResult, { status: 'ready' }>;
type DisabledOutcome = Extract<PollAnalysisDraftResult, { status: 'disabled' }>;
type FailedOutcome = Extract<PollAnalysisDraftResult, { status: 'failed' }>;
type FailureReason = FailedOutcome['reason'];
type TypedReason = Exclude<FailureReason, 'cancelled'>;

type Failure =
  /** The route answered 200 with a typed `failed` result from the analysis host. */
  | { kind: 'typed'; reason: TypedReason; httpStatus: number | null; outcome: FailedOutcome }
  /** The browser could not complete the request to Tanduna at all. */
  | { kind: 'connection' }
  /** The route redirected to sign-in: the session ended before the request. */
  | { kind: 'signed-out' }
  /** The route rejected the request with an ordinary JSON error and a non-200 status. */
  | { kind: 'route'; httpStatus: number; code: string | null; message: string | null }
  /** The route answered 200 with something that is not a recognized draft result. */
  | { kind: 'unexpected'; httpStatus: number };

type Phase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'cancelled' }
  | { kind: 'disabled'; outcome: DisabledOutcome }
  | { kind: 'failed'; failure: Failure }
  | { kind: 'ready' };

type FocusTarget = 'generate' | 'cancel' | 'notice' | 'draft';

interface RequestState {
  phase: Phase;
  /** The latest ready outcome, complete as returned. Kept until discarded or replaced. */
  draft: ReadyOutcome | null;
  /** Number of requests started by the person on this page. */
  attempt: number;
  /** Increments on every transition that should move focus; zero means untouched. */
  tick: number;
  focus: FocusTarget;
}

interface Settled {
  phase: Phase;
  focus: FocusTarget;
  draft?: ReadyOutcome;
}

/* Response parsing ----------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isAbortError(error: unknown): boolean {
  return isRecord(error) && error.name === 'AbortError';
}

/** `null` for an absent estimate, `undefined` for a malformed one. */
function parseEstimate(value: unknown): PollTokenEstimate | null | undefined {
  if (value === null || value === undefined) return null;
  if (
    !isRecord(value) ||
    !isInteger(value.min) ||
    !isInteger(value.max) ||
    !isString(value.basis) ||
    !isString(value.provenance)
  ) {
    return undefined;
  }
  return { min: value.min, max: value.max, basis: value.basis, provenance: value.provenance };
}

function parseProvenance(value: unknown): PollAnalysisDraftProvenance | null {
  if (
    !isRecord(value) ||
    value.source !== 'saved-proposal' ||
    !isString(value.projectId) ||
    !isString(value.projectSlug) ||
    !isString(value.proposalId) ||
    !isInteger(value.proposalRevision) ||
    !isStringArray(value.optionKeys)
  ) {
    return null;
  }
  return {
    source: 'saved-proposal',
    projectId: value.projectId,
    projectSlug: value.projectSlug,
    proposalId: value.proposalId,
    proposalRevision: value.proposalRevision,
    optionKeys: [...value.optionKeys],
  };
}

function parseDraft(value: unknown): PollAnalysisDraft | null {
  if (
    !isRecord(value) ||
    !Array.isArray(value.options) ||
    !isString(value.conclusion) ||
    !isStringArray(value.assumptions) ||
    !isString(value.responseId) ||
    !isString(value.model) ||
    !isInteger(value.generatedAt)
  ) {
    return null;
  }
  const options: AnalyzedPollOption[] = [];
  for (const raw of value.options) {
    if (
      !isRecord(raw) ||
      !isString(raw.key) ||
      !isString(raw.label) ||
      !isString(raw.explanation) ||
      !isStringArray(raw.risks)
    ) {
      return null;
    }
    const estimatedTokens = parseEstimate(raw.estimatedTokens);
    const estimatedDeveloperMinutes = parseEstimate(raw.estimatedDeveloperMinutes);
    if (estimatedTokens === undefined || estimatedDeveloperMinutes === undefined) return null;
    options.push({
      key: raw.key,
      label: raw.label,
      explanation: raw.explanation,
      estimatedTokens,
      estimatedDeveloperMinutes,
      risks: [...raw.risks],
    });
  }
  let advisory: PollAnalysisDraft['advisory'] = null;
  if (value.advisory !== null && value.advisory !== undefined) {
    const raw = value.advisory;
    if (
      !isRecord(raw) ||
      !isString(raw.recommendedOptionKey) ||
      !isString(raw.explanation) ||
      !isString(raw.source) ||
      !isString(raw.model) ||
      !isString(raw.provenance)
    ) {
      return null;
    }
    advisory = {
      recommendedOptionKey: raw.recommendedOptionKey,
      explanation: raw.explanation,
      source: raw.source,
      model: raw.model,
      provenance: raw.provenance,
    };
  }
  let usage: PollAnalysisDraft['usage'] = null;
  if (value.usage !== null && value.usage !== undefined) {
    const raw = value.usage;
    if (
      !isRecord(raw) ||
      !isInteger(raw.inputTokens) ||
      !isInteger(raw.outputTokens) ||
      !isInteger(raw.totalTokens)
    ) {
      return null;
    }
    usage = { inputTokens: raw.inputTokens, outputTokens: raw.outputTokens, totalTokens: raw.totalTokens };
  }
  return {
    options,
    advisory,
    conclusion: value.conclusion,
    assumptions: [...value.assumptions],
    responseId: value.responseId,
    model: value.model,
    generatedAt: value.generatedAt,
    usage,
  };
}

const FAILURE_REASONS: ReadonlySet<string> = new Set<FailureReason>([
  'configuration',
  'input',
  'network',
  'provider',
  'timeout',
  'cancelled',
  'incomplete',
  'declined',
  'invalid_output',
]);

function isFailureReason(value: unknown): value is FailureReason {
  return isString(value) && FAILURE_REASONS.has(value);
}

/** Accepts exactly the route's discriminated union; anything else is `null`. */
function parseOutcome(value: unknown): PollAnalysisDraftResult | null {
  if (!isRecord(value) || !isInteger(value.proposalRevision)) return null;
  const provenance = parseProvenance(value.provenance);
  if (!provenance) return null;
  const base = { proposalRevision: value.proposalRevision, provenance };
  if (value.status === 'disabled') return { status: 'disabled', ...base };
  if (value.status === 'ready') {
    const draft = parseDraft(value.draft);
    return draft ? { status: 'ready', draft, ...base } : null;
  }
  if (value.status === 'failed' && isFailureReason(value.reason)) {
    if (value.httpStatus === undefined) return { status: 'failed', reason: value.reason, ...base };
    if (isInteger(value.httpStatus)) {
      return { status: 'failed', reason: value.reason, httpStatus: value.httpStatus, ...base };
    }
  }
  return null;
}

/** Turns one HTTP response into the next state. Throws only for transport-level failures. */
async function settle(response: Response): Promise<Settled> {
  if (response.redirected) {
    return { phase: { kind: 'failed', failure: { kind: 'signed-out' } }, focus: 'notice' };
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    payload = undefined;
  }
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    return {
      phase: {
        kind: 'failed',
        failure: {
          kind: 'route',
          httpStatus: response.status,
          code: error && isString(error.code) ? error.code : null,
          message: error && isString(error.message) ? error.message : null,
        },
      },
      focus: 'notice',
    };
  }
  const outcome = parseOutcome(payload);
  if (!outcome) {
    return {
      phase: { kind: 'failed', failure: { kind: 'unexpected', httpStatus: response.status } },
      focus: 'notice',
    };
  }
  if (outcome.status === 'disabled') return { phase: { kind: 'disabled', outcome }, focus: 'notice' };
  if (outcome.status === 'ready') return { phase: { kind: 'ready' }, draft: outcome, focus: 'draft' };
  if (outcome.reason === 'cancelled') return { phase: { kind: 'cancelled' }, focus: 'notice' };
  return {
    phase: {
      kind: 'failed',
      failure: {
        kind: 'typed',
        reason: outcome.reason,
        httpStatus: outcome.httpStatus ?? null,
        outcome,
      },
    },
    focus: 'notice',
  };
}

/* Recovery copy --------------------------------------------------------------- */

interface FailureCopy {
  title: string;
  body: string;
  /** Offer "Try again" only where a fresh attempt could reasonably end differently. */
  retry: boolean;
  /** Offer the poll link when the proposal itself is the thing to look at. */
  poll: boolean;
  signIn: boolean;
}

const TYPED_COPY: Record<
  TypedReason,
  { title: string; body: (httpStatus: number | null) => string; retry: boolean }
> = {
  timeout: {
    title: 'Generation timed out.',
    body: () =>
      'The analysis provider did not answer within Tanduna’s time limit. No draft was applied or saved.',
    retry: true,
  },
  declined: {
    title: 'The provider declined to analyze this proposal.',
    body: () =>
      'It returned a refusal instead of an analysis. No draft was applied or saved. It reads only the saved proposal text, so a retry may end the same way.',
    retry: true,
  },
  invalid_output: {
    title: 'The generated output was unusable.',
    body: () =>
      'The provider’s reply did not match the required analysis structure, so Tanduna discarded it. Nothing was saved. A new attempt may produce a valid draft.',
    retry: true,
  },
  provider: {
    title: 'The analysis provider returned an error.',
    body: (httpStatus) =>
      `${httpStatus === null ? 'The provider answered with an error' : `The provider answered with HTTP ${httpStatus}`} instead of an analysis. Nothing was saved. Try again in a moment.`,
    retry: true,
  },
  network: {
    title: 'Tanduna could not reach the analysis provider.',
    body: () =>
      'The connection between Tanduna and the provider failed before a result arrived. Nothing was saved.',
    retry: true,
  },
  incomplete: {
    title: 'The analysis was cut off.',
    body: () =>
      'The provider stopped before completing the analysis, so Tanduna discarded the partial result. Nothing was saved.',
    retry: true,
  },
  configuration: {
    title: 'Draft generation is misconfigured.',
    body: () =>
      'An analysis provider is set up, but its configuration is incomplete, so no provider request was made. This is not a problem with the proposal or your permissions. Continue manually and tell a project maintainer.',
    retry: false,
  },
  input: {
    title: 'The saved proposal cannot be analyzed as it stands.',
    body: () =>
      'It did not pass the analyzer’s input checks, for example an option without an explanation or fewer than two options. Nothing was saved. Retrying without changing the proposal would fail the same way; continue manually.',
    retry: false,
  },
};

const SIGNED_OUT_COPY: FailureCopy = {
  title: 'Your sign-in could not be confirmed.',
  body: 'The request was redirected to sign-in, so it never reached the analysis step. Nothing was saved. Sign in again, then return to this page.',
  retry: false,
  poll: false,
  signIn: true,
};

function describeFailure(failure: Failure): FailureCopy {
  switch (failure.kind) {
    case 'typed': {
      const copy = TYPED_COPY[failure.reason];
      return {
        title: copy.title,
        body: copy.body(failure.httpStatus),
        retry: copy.retry,
        poll: false,
        signIn: false,
      };
    }
    case 'connection':
      return {
        title: 'The connection to Tanduna failed.',
        body: 'The browser could not complete the request, so it is unknown whether generation started. This request never saves anything, so nothing changed either way. Check the connection and try again.',
        retry: true,
        poll: false,
        signIn: false,
      };
    case 'signed-out':
      return SIGNED_OUT_COPY;
    case 'unexpected':
      return {
        title: 'Tanduna returned an unexpected response.',
        body: `The reply (HTTP ${failure.httpStatus}) was not a recognized analysis result, so it was discarded. Nothing was saved. Reload the page and try again.`,
        retry: true,
        poll: false,
        signIn: false,
      };
    case 'route': {
      const { httpStatus, code, message } = failure;
      if (httpStatus === 401 || code === 'UNAUTHORIZED') return SIGNED_OUT_COPY;
      if (httpStatus === 409 || code === 'INVALID_STATE') {
        return {
          title: 'Draft generation is no longer available for this poll.',
          body: `${message ?? 'Analysis can change during discussion only.'} The poll changed after this page loaded. Nothing was saved. Open the poll to see its current state.`,
          retry: false,
          poll: true,
          signIn: false,
        };
      }
      if (httpStatus === 404 || code === 'NOT_FOUND') {
        return {
          title: 'This proposal is not available to your account.',
          body: 'Tanduna could not find it, or your access changed after this page loaded. Nothing was saved.',
          retry: false,
          poll: true,
          signIn: false,
        };
      }
      if (httpStatus >= 500) {
        return {
          title: 'Tanduna could not process the request.',
          body: `Tanduna answered with HTTP ${httpStatus} before any analysis was produced. Nothing was saved. Try again in a moment.`,
          retry: true,
          poll: false,
          signIn: false,
        };
      }
      return {
        title: 'Tanduna rejected the request.',
        body: `${message ?? `The request was refused with HTTP ${httpStatus}.`} Nothing was saved.`,
        retry: false,
        poll: true,
        signIn: false,
      };
    }
  }
}

/* Formatting ------------------------------------------------------------------ */

const NUMBER = new Intl.NumberFormat('en-US');

/** Ranges are possible future work, never measured usage; null stays unknown. */
function estimateText(estimate: PollTokenEstimate | null, unit: string): string {
  if (estimate === null) return 'No estimate returned (unknown).';
  if (estimate.min === 0 && estimate.max === 0) return `0 ${unit} (explicitly none)`;
  if (estimate.min === estimate.max) return `${NUMBER.format(estimate.min)} ${unit}`;
  return `${NUMBER.format(estimate.min)}–${NUMBER.format(estimate.max)} ${unit}`;
}

/* Component --------------------------------------------------------------------- */

const INITIAL_STATE: RequestState = {
  phase: { kind: 'idle' },
  draft: null,
  attempt: 0,
  tick: 0,
  focus: 'generate',
};

export function PollAnalysisRequest({
  projectSlug,
  proposalId,
  proposalRevision,
  optionCount,
  pollPath,
  manualEditorId,
  renderReview,
}: {
  projectSlug: string;
  proposalId: string;
  /** The saved revision this page was rendered from. */
  proposalRevision: number;
  optionCount: number;
  pollPath: string;
  /** Id of the focusable manual-editor section rendered after this panel. */
  manualEditorId: string;
  renderReview?: (outcome: ReadyOutcome) => ReactNode;
}) {
  const projectPath = `/p/${encodeURIComponent(projectSlug)}`;
  const endpoint = `${projectPath}/proposals/${encodeURIComponent(proposalId)}/analysis/draft`;
  const [state, setState] = useState<RequestState>(INITIAL_STATE);
  const activeRef = useRef<AbortController | null>(null);
  const generateRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLElement>(null);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const scopeId = `${baseId}-scope`;
  const noticeTitleId = `${baseId}-notice-title`;
  const draftTitleId = `${baseId}-draft-title`;

  const generate = useCallback(() => {
    if (activeRef.current) return; // One request at a time; the button is also disabled.
    const controller = new AbortController();
    activeRef.current = controller;
    setState((previous) => ({
      ...previous,
      phase: { kind: 'loading' },
      attempt: previous.attempt + 1,
      focus: 'cancel',
      tick: previous.tick + 1,
    }));
    void (async () => {
      let next: Settled;
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        next = await settle(response);
      } catch (error) {
        next =
          controller.signal.aborted || isAbortError(error)
            ? { phase: { kind: 'cancelled' }, focus: 'notice' }
            : { phase: { kind: 'failed', failure: { kind: 'connection' } }, focus: 'notice' };
      }
      // A cancelled or superseded request has already been reported; drop its result.
      if (activeRef.current !== controller) return;
      activeRef.current = null;
      setState((previous) => ({ ...previous, ...next, tick: previous.tick + 1 }));
    })();
  }, [endpoint]);

  const cancel = useCallback(() => {
    const controller = activeRef.current;
    if (!controller) return;
    activeRef.current = null;
    controller.abort();
    setState((previous) => ({
      ...previous,
      phase: { kind: 'cancelled' },
      focus: 'notice',
      tick: previous.tick + 1,
    }));
  }, []);

  const discard = useCallback(() => {
    setState((previous) => ({
      ...previous,
      phase: { kind: 'idle' },
      draft: null,
      focus: 'generate',
      tick: previous.tick + 1,
    }));
  }, []);

  const continueManually = useCallback(() => {
    document.getElementById(manualEditorId)?.focus();
  }, [manualEditorId]);

  // Leaving the page abandons an in-flight request; nothing is retried or persisted.
  useEffect(
    () => () => {
      activeRef.current?.abort();
      activeRef.current = null;
    },
    [],
  );

  // Focus follows each transition: Cancel while loading, the notice on any
  // resolution, the draft region when a draft arrives, Generate after a discard.
  useEffect(() => {
    if (state.tick === 0) return;
    const target =
      state.focus === 'cancel'
        ? cancelRef.current
        : state.focus === 'notice'
          ? noticeRef.current
          : state.focus === 'draft'
            ? draftRef.current
            : generateRef.current;
    target?.focus();
  }, [state.tick, state.focus]);

  const { phase, draft, attempt } = state;
  const loading = phase.kind === 'loading';
  const failureCopy = phase.kind === 'failed' ? describeFailure(phase.failure) : null;
  const attemptNote = attempt > 1 ? `, attempt ${attempt}` : '';
  const announcement =
    phase.kind === 'loading'
      ? `Generating review draft${attemptNote}. Nothing is saved.`
      : phase.kind === 'ready' && draft
        ? `Review draft${attemptNote} generated from saved revision ${draft.proposalRevision}. It is not saved.`
        : phase.kind === 'cancelled'
          ? 'Generation cancelled. No draft was applied or saved.'
          : phase.kind === 'disabled'
            ? 'Draft generation is not configured. Manual editing is available.'
            : '';
  const earlierDraftNote = draft ? ' The earlier draft below is unchanged.' : '';

  const manualButton = (
    <button type="button" className="td-btn td-btn-ghost" onClick={continueManually}>
      Continue manual editing
    </button>
  );

  return (
    <>
      <section className={styles.panel} aria-labelledby={titleId} aria-busy={loading} data-phase={phase.kind}>
        <div className={styles.head}>
          <span className={styles.headIcon}>
            <Icon name="sparkle" />
          </span>
          <h2 id={titleId} className={styles.title}>
            AI review draft
          </h2>
          <div className={styles.headTags}>
            <Tag tone="neutral">Revision {proposalRevision}</Tag>
            <Tag tone="warning">Review only</Tag>
          </div>
        </div>

        <div className={styles.body}>
          <p>
            Generate a draft analysis of the saved options for your review: a conclusion, assumptions, estimate
            ranges with their basis, risks, and a recommended option when the facts support one.
          </p>
          <p>
            Generating it saves nothing, applies nothing to the editor, casts no vote and authorizes no work. Only
            the editor below saves anything.
          </p>
          <p id={scopeId} className={styles.scope}>
            Reads the saved proposal at revision {proposalRevision} with its {optionCount} options. Option keys,
            labels and order stay as saved.
          </p>
        </div>

        {phase.kind === 'loading' ? (
          <div className={styles.progress}>
            <span className={styles.spinner} aria-hidden="true" />
            <p>
              Generating review draft…{' '}
              {draft
                ? 'The earlier draft below stays until a new one arrives. Nothing is saved.'
                : 'Nothing is saved while this runs.'}
            </p>
          </div>
        ) : null}

        {phase.kind === 'cancelled' ? (
          <div
            ref={noticeRef}
            tabIndex={-1}
            role="group"
            aria-labelledby={noticeTitleId}
            className={styles.notice}
            data-tone="neutral"
          >
            <p id={noticeTitleId} className={styles.noticeTitle}>
              Generation cancelled.
            </p>
            <p>The request was stopped before a result arrived. No draft was applied or saved.{earlierDraftNote}</p>
          </div>
        ) : null}

        {phase.kind === 'disabled' ? (
          <div
            ref={noticeRef}
            tabIndex={-1}
            role="group"
            aria-labelledby={noticeTitleId}
            className={styles.notice}
            data-tone="neutral"
          >
            <p id={noticeTitleId} className={styles.noticeTitle}>
              Draft generation is not configured.
            </p>
            <p>
              No analysis provider is enabled on this Tanduna instance, so no provider request was made. This is not
              a permission or proposal problem. The manual editor below works as usual.
            </p>
          </div>
        ) : null}

        {phase.kind === 'failed' && failureCopy ? (
          <div
            ref={noticeRef}
            tabIndex={-1}
            role="alert"
            aria-labelledby={noticeTitleId}
            className={styles.notice}
            data-tone="danger"
          >
            <p id={noticeTitleId} className={styles.noticeTitle}>
              {failureCopy.title}
            </p>
            <p>
              {failureCopy.body}
              {earlierDraftNote}
            </p>
          </div>
        ) : null}

        {phase.kind === 'ready' && draft ? (
          <div
            ref={noticeRef}
            tabIndex={-1}
            role="group"
            aria-labelledby={noticeTitleId}
            className={styles.notice}
            data-tone="accent"
          >
            <p id={noticeTitleId} className={styles.noticeTitle}>
              Draft generated from saved revision {draft.proposalRevision}.
            </p>
            <p>Review it below. It is not saved, and the editor is unchanged.</p>
          </div>
        ) : null}

        <div className={styles.actions}>
          {phase.kind === 'idle' ? (
            <button
              ref={generateRef}
              type="button"
              className="td-btn td-btn-primary"
              onClick={generate}
              aria-describedby={scopeId}
            >
              Generate review draft
            </button>
          ) : null}
          {phase.kind === 'loading' ? (
            <>
              <button type="button" className="td-btn td-btn-primary" disabled>
                Generating…
              </button>
              <button ref={cancelRef} type="button" className="td-btn" onClick={cancel}>
                Cancel generation
              </button>
            </>
          ) : null}
          {phase.kind === 'cancelled' || (phase.kind === 'failed' && failureCopy?.retry) ? (
            <button ref={generateRef} type="button" className="td-btn td-btn-primary" onClick={generate}>
              Try again
            </button>
          ) : null}
          {phase.kind === 'ready' ? (
            <>
              <button ref={generateRef} type="button" className="td-btn" onClick={generate}>
                Generate again
              </button>
              <button type="button" className="td-btn" onClick={discard}>
                Discard draft
              </button>
            </>
          ) : null}
          {failureCopy?.poll ? (
            <Link href={pollPath} className="td-btn">
              Open poll
            </Link>
          ) : null}
          {failureCopy?.signIn ? (
            <Link href="/auth/sign-in" className="td-btn">
              Sign in
            </Link>
          ) : null}
          {manualButton}
        </div>

        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </p>
      </section>

      {draft && renderReview ? (
        <section ref={draftRef} tabIndex={-1} aria-labelledby={draftTitleId} className={styles.draft}>
          <h2 id={draftTitleId} className={styles.draftTitle}>Generated review draft — not saved</h2>
          {renderReview(draft)}
        </section>
      ) : draft ? (
        <GeneratedDraft
          outcome={draft}
          pageRevision={proposalRevision}
          regionRef={draftRef}
          titleId={draftTitleId}
        />
      ) : null}
    </>
  );
}

/* Generated draft region --------------------------------------------------------- */

function GeneratedDraft({
  outcome,
  pageRevision,
  regionRef,
  titleId,
}: {
  outcome: ReadyOutcome;
  pageRevision: number;
  regionRef: RefObject<HTMLElement | null>;
  titleId: string;
}) {
  const { draft, provenance, proposalRevision } = outcome;
  const noteId = `${titleId}-note`;
  const recommendedIndex = draft.advisory
    ? draft.options.findIndex((option) => option.key === draft.advisory?.recommendedOptionKey)
    : -1;
  const recommended = recommendedIndex >= 0 ? draft.options[recommendedIndex] : undefined;

  return (
    <section
      ref={regionRef}
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-describedby={noteId}
      className={styles.draft}
    >
      <div className={styles.draftHead}>
        <h2 id={titleId} className={styles.draftTitle}>
          Generated review draft — not saved
        </h2>
        <div className={styles.headTags}>
          <Tag tone="warning">Not saved</Tag>
          <Tag tone="neutral">From revision {proposalRevision}</Tag>
        </div>
      </div>

      <div className={styles.draftBody}>
        <p id={noteId} className={styles.note}>
          Review material generated from the saved proposal. Nothing here has been saved, applied to the editor, voted
          on or authorized. To keep any of it, enter it in the editor below by hand.
        </p>
        {proposalRevision !== pageRevision ? (
          <p className={styles.warn}>
            This page loaded revision {pageRevision}, but the draft was generated from revision {proposalRevision}. The
            proposal changed in between; reload before relying on this draft.
          </p>
        ) : null}

        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Generated from</h3>
          <dl className={styles.facts}>
            <dt>Source</dt>
            <dd>Saved proposal</dd>
            <dt>Project</dt>
            <dd>
              {provenance.projectSlug} <code className={styles.key}>{provenance.projectId}</code>
            </dd>
            <dt>Proposal</dt>
            <dd>
              <code className={styles.key}>{provenance.proposalId}</code>
            </dd>
            <dt>Revision</dt>
            <dd>{provenance.proposalRevision}</dd>
            <dt>Options</dt>
            <dd>
              {provenance.optionKeys.length === 0 ? (
                'None listed.'
              ) : (
                <ul>
                  {provenance.optionKeys.map((key, index) => (
                    <li key={`${index}:${key}`}>
                      <code className={styles.key}>{key}</code>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </dl>
        </div>

        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Conclusion</h3>
          <p className={styles.prose}>{draft.conclusion.trim() || 'No conclusion was returned.'}</p>
        </div>

        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Assumptions</h3>
          {draft.assumptions.length === 0 ? (
            <p className={styles.prose}>No assumptions were listed.</p>
          ) : (
            <ul className={styles.list}>
              {draft.assumptions.map((assumption, index) => (
                <li key={`${index}:${assumption}`}>{assumption}</li>
              ))}
            </ul>
          )}
        </div>

        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Generated recommendation</h3>
          {draft.advisory ? (
            <div className={styles.reco}>
              <div className={styles.recoHead}>
                <Tag tone="accent">Generated</Tag>
                <span>Not the saved recommendation. Not a vote or a decision.</span>
              </div>
              <p className={styles.recoOption}>
                <b>
                  {recommended
                    ? `${recommendedIndex + 1}. ${recommended.label}`
                    : draft.advisory.recommendedOptionKey}
                </b>{' '}
                <code className={styles.key}>{draft.advisory.recommendedOptionKey}</code>
              </p>
              <dl className={styles.facts}>
                <dt>Source</dt>
                <dd>{draft.advisory.source}</dd>
                <dt>Method</dt>
                <dd>{draft.advisory.model}</dd>
                <dt>Provenance</dt>
                <dd>{draft.advisory.provenance}</dd>
              </dl>
              <details className="td-details">
                <summary>Explanation as generated</summary>
                <div className="td-details-body">
                  <p className={styles.prose}>{draft.advisory.explanation}</p>
                </div>
              </details>
            </div>
          ) : (
            <p className={styles.prose}>
              No option recommended. The generated analysis did not find enough support in the saved proposal to
              prefer one option.
            </p>
          )}
        </div>

        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Option analysis</h3>
          <p className={styles.blockSub}>
            Same options, keys and order as saved. Ranges are estimates of possible future work, not measured usage.
            Risks include the ones already saved.
          </p>
          <ol className={styles.options}>
            {draft.options.map((option, index) => (
              <li key={option.key} className={styles.option}>
                <div className={styles.optionHead}>
                  <h4 className={styles.optionTitle}>
                    {index + 1}. {option.label}
                  </h4>
                  <code className={styles.key}>{option.key}</code>
                  {draft.advisory?.recommendedOptionKey === option.key ? (
                    <Tag tone="accent">Recommended</Tag>
                  ) : null}
                </div>
                <dl className={styles.facts}>
                  <dt>Agent tokens</dt>
                  <dd>
                    <b>{estimateText(option.estimatedTokens, 'tokens')}</b>
                  </dd>
                  {option.estimatedTokens ? (
                    <>
                      <dt>Basis</dt>
                      <dd>{option.estimatedTokens.basis}</dd>
                      <dt>Source</dt>
                      <dd>{option.estimatedTokens.provenance}</dd>
                    </>
                  ) : null}
                  <dt>Developer effort</dt>
                  <dd>
                    <b>{estimateText(option.estimatedDeveloperMinutes, 'person-minutes')}</b>
                  </dd>
                  {option.estimatedDeveloperMinutes ? (
                    <>
                      <dt>Basis</dt>
                      <dd>{option.estimatedDeveloperMinutes.basis}</dd>
                      <dt>Source</dt>
                      <dd>{option.estimatedDeveloperMinutes.provenance}</dd>
                    </>
                  ) : null}
                  <dt>Risks</dt>
                  <dd>
                    {option.risks.length === 0 ? (
                      'None listed.'
                    ) : (
                      <ul>
                        {option.risks.map((risk, riskIndex) => (
                          <li key={`${riskIndex}:${risk}`}>{risk}</li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </dl>
              </li>
            ))}
          </ol>
        </div>

        <p className={styles.footnote}>
          The provider’s model, response identity, generation time and token usage for this call are kept with the
          draft on this page. Usage describes this generation only; it is not an implementation estimate, a price or
          a budget.
        </p>
      </div>
    </section>
  );
}

/* Manual editor wrapper -------------------------------------------------------- */

/**
 * Focusable, labelled section for the saved-analysis form. The request panel's
 * "Continue manual editing" control moves focus here; the form itself is untouched.
 */
export function ManualAnalysisSection({ id, children }: { id: string; children: ReactNode }) {
  const headingId = `${id}-title`;
  return (
    <section id={id} tabIndex={-1} aria-labelledby={headingId} className={styles.manual}>
      <div>
        <h2 id={headingId} className={styles.manualTitle}>
          Saved analysis
        </h2>
        <p className={styles.manualSub}>
          Edit estimates, risks and the saved recommendation by hand. Saving here is the only action on this page
          that changes the proposal.
        </p>
      </div>
      {children}
    </section>
  );
}
