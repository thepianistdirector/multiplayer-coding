'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FixedOrganization } from '../../lib/organization-project-form';
import {
  REPOSITORY_CANDIDATES_URL,
  REPOSITORY_START_URL,
  REPOSITORY_VERIFY_URL,
  fieldId,
  isLiveChoice,
  isRepositoryChoice,
  isRepositoryChoiceList,
  repositoryVisibilityProblem,
  type ProjectDraft,
  type RepositoryChoice,
} from '../../lib/project-create-form';
import {
  extractAuthorizationState,
  persistCreationContinuation,
  sessionStorageOrNull,
} from '../../lib/project-creation-return';
import { errorMessageFrom } from '../../lib/project-media-form';
import { Tag } from './Tag';

/**
 * What the creation form hands the hook so the GitHub round trip can come back
 * to the same creation: the current actor, the fixed organization or null for a
 * personal creation, and a snapshot of the draft exactly as the form holds it
 * now. The draft key is always the canonical one for that actor and target. Both
 * the draft and the per-tab record are stored and read back before leaving.
 */
export interface CreationContinuation {
  actorId: string;
  organization: FixedOrganization | null;
  snapshot: () => Omit<ProjectDraft, 'version' | 'savedAt'>;
}

const START_UNREADABLE = 'GitHub authorization could not start. Try again.';
/** Shown when the draft or the per-tab record could not be confirmed in storage; GitHub is not opened and nothing claims the draft is kept. */
export const CONTINUATION_NOT_STORED = 'The draft could not be stored for the GitHub round trip, so GitHub was not opened. Try again.';

export interface RepositoryChoicesResult {
  candidates: RepositoryChoice[];
  installationUrl: string | null;
}

export type RepositoryPending = 'loading' | 'authorizing' | null;

/**
 * Where the one server verification of the chosen candidate stands. `requestedId`
 * is the id that was sent; the returned candidate normally carries the same id,
 * and the owner adopts the returned one when it differs. A verification is only
 * meaningful for the id it was requested for and only until the returned
 * candidate expires.
 */
export type RepositoryVerification =
  | { status: 'none' }
  | { status: 'verifying'; requestedId: string }
  | { status: 'verified'; requestedId: string; candidate: RepositoryChoice; verifiedAt: number }
  | { status: 'failed'; requestedId: string; message: string; gone: boolean };

/** True when the verification state is about this candidate id, whatever its outcome. */
export function verificationConcerns(verification: RepositoryVerification, id: string): boolean {
  if (!id || verification.status === 'none') return false;
  if (verification.requestedId === id) return true;
  return verification.status === 'verified' && verification.candidate.id === id;
}

/** The verified candidate for this id, while it is still live. Listing or restoring an id never yields one. */
export function verifiedChoiceFor(verification: RepositoryVerification, id: string, now = Date.now()): RepositoryChoice | null {
  if (verification.status !== 'verified' || !verificationConcerns(verification, id)) return null;
  return isLiveChoice(verification.candidate, now) ? verification.candidate : null;
}

const VERIFY_FALLBACK = 'GitHub could not confirm that repository. Retry, reload choices, or choose another.';
const VERIFY_GONE = 'That repository choice is no longer available; it expired or was withdrawn. Reload choices and choose again.';
const VERIFY_TRANSPORT = 'The connection failed before the server confirmed the repository. Retry when you are back online.';

/**
 * The GitHub requests the new-project page makes, with the bookkeeping that
 * keeps a late answer from overwriting a newer one. `authorize` navigates the
 * whole window to the address the server returns; it never claims anything
 * from browser state. `reload` replaces the candidate list only after the
 * server answered with a well-formed list. `verify` asks the server to confirm
 * one chosen candidate; the answer counts only if it is still the latest
 * request, so an old answer can never verify a newer choice. A successful
 * reload forgets the verification, because the fresh list is only an
 * enumeration; the owner verifies its choice again.
 *
 * With a `continuation`, `authorize` stores the closed per-tab creation record
 * under the exact state of the returned authorization URL and confirms the write
 * before the window leaves; when the state cannot be read or the record cannot
 * be confirmed, GitHub is not opened and the current controls stay.
 */
export function useRepositoryChoices(initial: RepositoryChoicesResult, continuation?: CreationContinuation) {
  const [candidates, setCandidates] = useState<RepositoryChoice[]>(initial.candidates);
  const [installationUrl, setInstallationUrl] = useState<string | null>(initial.installationUrl);
  const [pending, setPending] = useState<RepositoryPending>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [verification, setVerification] = useState<RepositoryVerification>({ status: 'none' });
  const version = useRef(0);
  const verifyVersion = useRef(0);
  const active = useRef(true);
  const continuationRef = useRef(continuation);
  continuationRef.current = continuation;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  // Re-render at the next expiry so a choice stops being offered the moment it lapses.
  useEffect(() => {
    const future = candidates.map((choice) => choice.expiresAt).filter((at) => Number.isFinite(at) && at > now);
    if (verification.status === 'verified' && verification.candidate.expiresAt > now) future.push(verification.candidate.expiresAt);
    if (future.length === 0) return;
    const next = Math.min(...future) - now;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(next, 250), 2_147_000_000));
    return () => clearTimeout(timer);
  }, [candidates, verification, now]);

  const clearVerification = useCallback(() => {
    verifyVersion.current += 1;
    setVerification({ status: 'none' });
  }, []);

  const reload = useCallback(async (): Promise<boolean> => {
    const mine = ++version.current;
    setPending('loading');
    setError(null);
    try {
      const response = await fetch(REPOSITORY_CANDIDATES_URL, { cache: 'no-store', headers: { Accept: 'application/json' } });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorMessageFrom(body, 'Repository choices could not be loaded. Try again.'));
      const record = body as { candidates?: unknown; installationUrl?: unknown } | null;
      if (!record || !isRepositoryChoiceList(record.candidates)) {
        throw new Error('Repository choices could not be read. Try again.');
      }
      if (!active.current || mine !== version.current) return false;
      // A fresh enumeration; whatever was verified before is verified again against it.
      verifyVersion.current += 1;
      setVerification({ status: 'none' });
      setCandidates(record.candidates);
      setInstallationUrl(typeof record.installationUrl === 'string' ? record.installationUrl : null);
      setLoadedAt(Date.now());
      setNow(Date.now());
      return true;
    } catch (cause) {
      if (active.current && mine === version.current) {
        setError(cause instanceof Error ? cause.message : 'Repository choices could not be loaded.');
      }
      return false;
    } finally {
      if (active.current && mine === version.current) setPending(null);
    }
  }, []);

  const authorize = useCallback(async (): Promise<void> => {
    const mine = ++version.current;
    setPending('authorizing');
    setError(null);
    try {
      const response = await fetch(REPOSITORY_START_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ purpose: 'project_creation', projectSlug: null }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorMessageFrom(body, START_UNREADABLE));
      const url = (body as { authorizationUrl?: unknown } | null)?.authorizationUrl;
      if (typeof url !== 'string' || url.length === 0) throw new Error(START_UNREADABLE);
      if (!active.current || mine !== version.current) return;
      const creation = continuationRef.current;
      if (creation) {
        // The state is read from the URL the browser is about to visit; it is correlation
        // for the way back, nothing more. Without exactly one bounded state nothing starts.
        const state = extractAuthorizationState(url);
        if (!state) throw new Error(START_UNREADABLE);
        // The exact current draft and the record are both written and read back; if either
        // cannot be confirmed, GitHub is not opened and every control stays as it is.
        const stored = persistCreationContinuation(sessionStorageOrNull(), {
          state,
          actorId: creation.actorId,
          organization: creation.organization,
          draft: creation.snapshot(),
          now: Date.now(),
          serverExpiresAt: (body as { expiresAt?: unknown } | null)?.expiresAt,
        });
        if (!stored) throw new Error(CONTINUATION_NOT_STORED);
      }
      window.location.assign(url);
      // The window is leaving; the button stays in its pending state until it does.
    } catch (cause) {
      if (active.current && mine === version.current) {
        setError(cause instanceof Error ? cause.message : 'GitHub authorization could not start.');
        setPending(null);
      }
    }
  }, []);

  const verify = useCallback(async (candidateId: string): Promise<boolean> => {
    if (!candidateId) {
      clearVerification();
      return false;
    }
    const mine = ++verifyVersion.current;
    setVerification({ status: 'verifying', requestedId: candidateId });
    const fail = (message: string, gone: boolean) => {
      if (active.current && mine === verifyVersion.current) {
        setVerification({ status: 'failed', requestedId: candidateId, message, gone });
      }
      return false;
    };
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(REPOSITORY_VERIFY_URL, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ candidateId }),
      });
      body = await response.json().catch(() => null);
    } catch {
      return fail(VERIFY_TRANSPORT, false);
    }
    if (!active.current || mine !== verifyVersion.current) return false;
    if (!response.ok) {
      const gone = response.status === 404 || response.status === 409 || response.status === 410;
      return fail(errorMessageFrom(body, gone ? VERIFY_GONE : VERIFY_FALLBACK), gone);
    }
    const candidate = (body as { candidate?: unknown } | null)?.candidate;
    if (!isRepositoryChoice(candidate)) return fail('The server answered without readable repository facts. Retry.', false);
    if (!isLiveChoice(candidate)) return fail(VERIFY_GONE, true);
    // The list shows the verified facts from here on; a rotated id is listed beside the old one until the next reload.
    setCandidates((current) =>
      current.some((choice) => choice.id === candidate.id)
        ? current.map((choice) => (choice.id === candidate.id ? candidate : choice))
        : [...current, candidate],
    );
    setVerification({ status: 'verified', requestedId: candidateId, candidate, verifiedAt: Date.now() });
    setNow(Date.now());
    return true;
  }, [clearVerification]);

  return { candidates, installationUrl, pending, error, loadedAt, now, verification, reload, authorize, verify, clearVerification };
}

const RETURN_MESSAGE: Record<string, { tone: 'success' | 'neutral' | 'danger'; text: string }> = {
  connected: { tone: 'success', text: 'GitHub authorization finished. Your draft is kept; choose a repository below.' },
  cancelled: { tone: 'neutral', text: 'GitHub authorization was cancelled. Your draft is kept; authorize again when you are ready.' },
  install_required: {
    tone: 'danger',
    text: 'The GitHub App is not installed on your account yet. Install it, then reload choices.',
  },
  failed: {
    tone: 'danger',
    text: 'GitHub authorization returned without a confirmed result. Your draft is kept; reload choices to see what is connected, or authorize again.',
  },
};

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * Step one of creating a project: which personal GitHub repository it is built
 * from. The list comes from the server's short-lived candidates; the person
 * picks one with a real radio group, and the server confirms that one choice
 * before anything else is enabled. A private repository is offered but
 * disabled while the project is public, so the reason is visible instead of
 * the option vanishing. Empty, cancelled, failed, expired and unconfirmed
 * states each say what to do next.
 */
export function ProjectRepositoryPicker({
  candidates,
  installationUrl,
  identityLogin,
  returnStatus,
  selectedId,
  projectVisibility,
  onSelect,
  onReload,
  onAuthorize,
  onRetryVerify,
  pending,
  error,
  verification,
  now,
  loadedAt,
  staleNotice,
  fieldError,
  disabled = false,
}: {
  candidates: RepositoryChoice[];
  installationUrl: string | null;
  identityLogin: string | null;
  returnStatus: string | null;
  selectedId: string;
  projectVisibility: string;
  onSelect: (id: string) => void;
  onReload: () => void;
  onAuthorize: () => void;
  /** Verify the current choice again after a failed verification. */
  onRetryVerify: () => void;
  pending: RepositoryPending;
  error: string | null;
  verification: RepositoryVerification;
  now: number;
  /** When the list was last refreshed in this page; null means it is the page's initial read. */
  loadedAt: number | null;
  /** Set by the owner when a saved choice stopped being available. */
  staleNotice: string | null;
  fieldError?: string | undefined;
  disabled?: boolean;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const verifyErrorRef = useRef<HTMLDivElement>(null);
  const listId = fieldId('repository');
  const errorId = `${listId}-error`;
  const busy = pending !== null;

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const verifyFailed = verification.status === 'failed' && verificationConcerns(verification, selectedId) ? verification : null;
  useEffect(() => {
    if (verifyFailed) verifyErrorRef.current?.focus();
  }, [verifyFailed]);

  const returned = returnStatus && loadedAt === null ? RETURN_MESSAGE[returnStatus] : undefined;
  const unknownReturn = returnStatus && loadedAt === null && !returned;
  const live = useMemo(() => candidates.filter((choice) => isLiveChoice(choice, now)), [candidates, now]);
  const expiredCount = candidates.length - live.length;
  const publicOnly = projectVisibility === 'PUBLIC';
  const verifying = verification.status === 'verifying' ? verification.requestedId : null;
  const verified = verifiedChoiceFor(verification, selectedId, now);
  const failedName = verifyFailed ? candidates.find((choice) => choice.id === verifyFailed.requestedId)?.fullName ?? null : null;

  const validUntil = (choice: RepositoryChoice) => TIME.format(new Date(choice.expiresAt));

  return (
    <div className="grid gap-3" aria-busy={busy || verifying !== null || undefined}>
      {returned ? (
        <p role="status" className="td-notice" data-tone={returned.tone === 'neutral' ? undefined : returned.tone}>
          {returned.text}
          {returnStatus === 'install_required' && installationUrl ? (
            <>
              {' '}
              <a href={installationUrl}>Open the GitHub App settings</a>
            </>
          ) : null}
        </p>
      ) : null}
      {unknownReturn ? (
        <p role="status" className="td-notice">
          GitHub returned an unexpected status. Reload choices to see what is available.
        </p>
      ) : null}
      {staleNotice ? (
        <p role="status" className="td-notice" data-tone="danger">
          {staleNotice}
        </p>
      ) : null}
      {error ? (
        <div ref={errorRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone={/not configured/i.test(error) ? 'accent' : 'danger'}>
          {/not configured/i.test(error) ? (
            <p>Repository connection is not configured on this server.</p>
          ) : error === CONTINUATION_NOT_STORED ? (
            <p className="font-medium text-[var(--text-primary)]">{error}</p>
          ) : (
            <>
              <p className="font-medium text-[var(--text-primary)]">GitHub did not answer as expected.</p>
              <p>{error}</p>
              <p>Your draft is kept. Reload choices, or authorize GitHub again.</p>
            </>
          )}
        </div>
      ) : null}
      {verifyFailed ? (
        <div ref={verifyErrorRef} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p className="font-medium text-[var(--text-primary)]">
            {failedName ? `${failedName} was not confirmed.` : 'The repository choice was not confirmed.'}
          </p>
          <p>{verifyFailed.message}</p>
          <p>Your draft is kept. The details stay locked until a repository is confirmed.</p>
          <div className="td-form-actions mt-1">
            {!verifyFailed.gone ? (
              <button type="button" className="td-btn td-btn-sm" disabled={disabled || busy} onClick={onRetryVerify}>
                Retry confirmation
              </button>
            ) : null}
            <button type="button" className="td-btn td-btn-ghost td-btn-sm" disabled={disabled || busy} onClick={onReload}>
              {pending === 'loading' ? 'Loading choices…' : 'Reload choices'}
            </button>
          </div>
        </div>
      ) : null}

      {live.length > 0 ? (
        <fieldset
          className="td-fieldset !gap-2"
          aria-describedby={fieldError ? errorId : undefined}
          disabled={disabled || busy}
        >
          <legend className="td-label !mb-0" id={listId}>
            Repositories you own
            {identityLogin ? <span className="font-normal text-[var(--text-muted)]"> · GitHub account {identityLogin}</span> : null}
          </legend>
          <ul className="td-options">
            {live.map((choice) => {
              const id = `${listId}-${choice.id}`;
              const problem = repositoryVisibilityProblem(projectVisibility, choice);
              const blocked = Boolean(problem);
              const isSelected = selectedId === choice.id;
              const isVerifying = verifying === choice.id;
              const isVerified = verified !== null && verified.id === choice.id;
              return (
                <li key={choice.id} className="td-option" aria-disabled={blocked || undefined} style={blocked ? { opacity: 0.6 } : undefined}>
                  <input
                    id={id}
                    className="td-option-radio"
                    type="radio"
                    name="repositoryChoice"
                    value={choice.id}
                    checked={isSelected}
                    disabled={blocked}
                    aria-describedby={`${id}-facts`}
                    onChange={() => onSelect(choice.id)}
                  />
                  <div className="td-option-body">
                    <div className="td-option-head">
                      <label htmlFor={id} className="td-option-title break-all">
                        {choice.fullName}
                      </label>
                      <Tag tone={choice.visibility === 'PUBLIC' ? 'success' : 'muted'}>
                        {choice.visibility === 'PUBLIC' ? 'Public' : 'Private'}
                      </Tag>
                      {isVerified ? <Tag tone="accent">Confirmed</Tag> : null}
                    </div>
                    <p id={`${id}-facts`} className="td-row-facts">
                      <span>
                        Default branch <span className="font-mono text-[12px] text-[var(--text-secondary)]">{choice.defaultBranch}</span>
                      </span>
                      <span>
                        Choice valid until <span suppressHydrationWarning>{validUntil(choice)}</span>
                      </span>
                      {choice.installationAccountLogin && choice.installationAccountLogin !== identityLogin ? (
                        <span>App installed on {choice.installationAccountLogin}</span>
                      ) : null}
                      {isVerifying ? <span role="status">Confirming with GitHub…</span> : null}
                      {isSelected && !isVerifying && !isVerified && !verifyFailed ? <span>Not confirmed yet</span> : null}
                    </p>
                    {blocked ? <p className="td-hint !mt-0">Private repository: not available while the project is public.</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {publicOnly && live.some((choice) => choice.visibility === 'PRIVATE') ? (
            <p className="td-hint !mt-0">A public project needs a public repository. Unlisted and private projects may use either.</p>
          ) : null}
          {expiredCount > 0 ? (
            <p className="td-hint !mt-0">
              {expiredCount === 1 ? 'One earlier choice has expired' : `${expiredCount} earlier choices have expired`} and is no
              longer listed. Reload choices to see it again.
            </p>
          ) : null}
          {fieldError ? (
            <p id={errorId} className="td-error !mt-0">
              {fieldError}
            </p>
          ) : null}
        </fieldset>
      ) : (
        <div className="td-empty" data-align="start" id={listId} tabIndex={-1} aria-describedby={fieldError ? errorId : undefined}>
          <p className="td-empty-title">
            {candidates.length > 0 ? 'Your repository choices have expired' : 'No repositories to choose from yet'}
          </p>
          <p>
            {candidates.length > 0
              ? 'Choices last a short while after GitHub answers. Reload choices to list them again.'
              : identityLogin
                ? `GitHub account ${identityLogin} is linked, but the GitHub App lists no repository you own. Grant it access to one, then reload choices.`
                : 'Authorize GitHub to list the repositories you own personally.'}
          </p>
          {fieldError ? (
            <p id={errorId} className="td-error">
              {fieldError}
            </p>
          ) : null}
        </div>
      )}

      <div className="td-form-actions">
        <button
          type="button"
          className={live.length === 0 && !identityLogin ? 'td-btn td-btn-primary' : 'td-btn'}
          disabled={disabled || busy}
          onClick={onAuthorize}
        >
          {pending === 'authorizing' ? 'Opening GitHub…' : identityLogin ? 'Authorize GitHub again' : 'Authorize GitHub'}
        </button>
        <button type="button" className="td-btn td-btn-ghost" disabled={disabled || busy} onClick={onReload}>
          {pending === 'loading' ? 'Loading choices…' : 'Reload choices'}
        </button>
        {installationUrl ? (
          <a className="td-btn td-btn-ghost" href={installationUrl}>
            Choose repositories in the GitHub App
          </a>
        ) : null}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {pending === 'loading'
          ? 'Loading repository choices'
          : pending === 'authorizing'
            ? 'Opening GitHub'
            : verifying !== null
              ? 'Confirming the repository with GitHub'
              : verified !== null
                ? `${verified.fullName} confirmed`
                : ''}
      </span>
    </div>
  );
}
