'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GitHubRepositoryCandidateRecord } from '@multiplayer/server';
import type { publicRepositoryConnection } from '../../lib/github-connection-handlers';

type Connection = NonNullable<ReturnType<typeof publicRepositoryConnection>>;
type Candidate = Pick<GitHubRepositoryCandidateRecord, 'id' | 'fullName' | 'expiresAt'>;
type CandidateResponse = { candidates: Candidate[]; installationUrl: string | null };
const base = '/api/v1/github/connections';

async function readResponse(response: Response) {
  const body = await response.json();
  if (!response.ok)
    throw new Error(body?.error?.message || 'GitHub request was not confirmed. Try again.');
  return body;
}

/** Reconcile the displayed choice with the latest saved candidates and their expiry. */
export function currentRepositoryCandidate(
  candidates: readonly Candidate[],
  selectedId: string,
  now = Date.now(),
): Candidate | null {
  return candidates.find((candidate) =>
    candidate.id === selectedId && Number.isFinite(candidate.expiresAt) && candidate.expiresAt > now,
  ) ?? null;
}

/** A selection is displayed as saved only after the project endpoint confirms it. */
export async function readRepositoryConnection(projectSlug: string, request: typeof fetch = fetch): Promise<Connection | null> {
  const saved = await readResponse(await request(`${base}/project/${encodeURIComponent(projectSlug)}`, { cache: 'no-store' }));
  if (!Object.prototype.hasOwnProperty.call(saved, 'connection') || (saved.connection !== null && !saved.connection?.id)) {
    throw new Error('The saved repository status could not be read. Reload choices to retry.');
  }
  return saved.connection;
}

export async function selectAndReadRepository(
  projectSlug: string,
  candidateId: string,
  request: typeof fetch = fetch,
): Promise<Connection> {
  const selected = await readResponse(
    await request(`${base}/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ projectSlug, candidateId }),
    }),
  );
  if (!selected.connection?.id)
    throw new Error('Repository selection was not confirmed. Try again.');
  const saved = await readRepositoryConnection(projectSlug, request);
  if (
    !saved ||
    saved.id !== selected.connection.id ||
    saved.repositoryId !== selected.connection.repositoryId
  ) {
    throw new Error('The saved repository could not be confirmed. Reload its status or try again.');
  }
  return saved;
}

export function GitHubRepositoryConnection({
  projectSlug,
  initialConnection,
  canConnect,
  enabled,
  callbackStatus,
}: {
  projectSlug: string;
  initialConnection: Connection | null;
  canConnect: boolean;
  enabled: boolean;
  callbackStatus?: string;
}) {
  const router = useRouter();
  const [connection, setConnection] = useState(initialConnection);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [installationUrl, setInstallationUrl] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const selectedCandidate = currentRepositoryCandidate(candidates, selectedId);
  const [pending, setPending] = useState<'loading' | 'discovering' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const busy = useRef(false);
  const requestVersion = useRef(0);
  const active = useRef(true);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    requestVersion.current += 1;
    busy.current = false;
    setPending(null);
    setConnection(initialConnection);
    setUnconfirmed(false);
    setConfirmed(false);
  }, [initialConnection, projectSlug]);

  useEffect(() => {
    if (!selectedId) return;
    const candidate = currentRepositoryCandidate(candidates, selectedId);
    if (!candidate) {
      setSelectedId('');
      return;
    }
    const timer = setTimeout(
      () => setSelectedId((current) => current === candidate.id ? '' : current),
      candidate.expiresAt - Date.now(),
    );
    return () => clearTimeout(timer);
  }, [candidates, selectedId]);

  const loadCandidates = useCallback(async () => {
    if (busy.current) return;
    const version = ++requestVersion.current;
    busy.current = true;
    setPending('loading');
    setError(null);
    try {
      const [result, saved]: [CandidateResponse, Connection | null] = await Promise.all([
        fetch(`${base}/candidates?projectSlug=${encodeURIComponent(projectSlug)}`, { cache: 'no-store' }).then(readResponse),
        readRepositoryConnection(projectSlug),
      ]);
      if (!Array.isArray(result.candidates))
        throw new Error('Repository choices could not be loaded. Try again.');
      if (!active.current || version !== requestVersion.current) return;
      setConnection(saved);
      setUnconfirmed(false);
      setConfirmed(false);
      setCandidates(result.candidates);
      setSelectedId((current) => currentRepositoryCandidate(result.candidates, current)?.id ?? '');
      setInstallationUrl(result.installationUrl);
      setLoaded(true);
    } catch (cause) {
      if (active.current && version === requestVersion.current) {
        setUnconfirmed(true);
        setError(
          cause instanceof Error ? cause.message : 'Repository choices could not be loaded.',
        );
      }
    } finally {
      if (version === requestVersion.current) {
        busy.current = false;
        if (active.current) setPending(null);
      }
    }
  }, [projectSlug]);
  useEffect(() => {
    if (canConnect && enabled) void loadCandidates();
  }, [canConnect, enabled, loadCandidates]);

  const discover = async () => {
    if (busy.current) return;
    const version = ++requestVersion.current;
    busy.current = true;
    setPending('discovering');
    setError(null);
    try {
      const result = await readResponse(
        await fetch(`${base}/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ projectSlug }),
        }),
      );
      if (typeof result.authorizationUrl !== 'string')
        throw new Error('GitHub authorization could not start. Try again.');
      if (active.current && version === requestVersion.current) window.location.assign(result.authorizationUrl);
    } catch (cause) {
      if (active.current && version === requestVersion.current)
        setError(cause instanceof Error ? cause.message : 'GitHub authorization could not start.');
      if (version === requestVersion.current) {
        busy.current = false;
        if (active.current) setPending(null);
      }
    }
  };
  const save = async () => {
    if (busy.current) return;
    if (!currentRepositoryCandidate(candidates, selectedId)) {
      setSelectedId('');
      setError('This repository choice expired or is no longer available. Reload choices and choose again.');
      return;
    }
    const version = ++requestVersion.current;
    busy.current = true;
    setPending('saving');
    setError(null);
    setConfirmed(false);
    setUnconfirmed(true);
    try {
      const saved = await selectAndReadRepository(projectSlug, selectedId);
      if (active.current && version === requestVersion.current) {
        setConnection(saved);
        setUnconfirmed(false);
        setConfirmed(true);
        router.refresh();
      }
    } catch (cause) {
      if (active.current && version === requestVersion.current)
        setError(
          cause instanceof Error ? cause.message : 'Repository selection was not confirmed.',
        );
    } finally {
      if (version === requestVersion.current) {
        busy.current = false;
        if (active.current) setPending(null);
      }
    }
  };

  return (
    <section aria-labelledby="github-repository-title" className="min-w-0 space-y-3">
      <h2 id="github-repository-title" className="font-medium">
        GitHub repository
      </h2>
      {unconfirmed ? <p role="status" className="text-sm">Repository status is unconfirmed. Reload choices to check the saved connection.</p> : null}
      {connection ? (
        <div className="space-y-1 text-sm">
          {unconfirmed ? <p>Last confirmed repository:</p> : null}
          <a href={connection.htmlUrl} className="td-link break-all">
            {connection.fullName}
          </a>
          <p>
            Public repository · Default branch:{' '}
            <span className="break-all">{connection.defaultBranch}</span>
          </p>
          <p>Observed repository license: {connection.license?.spdxId || 'Not established'}.</p>
          {!connection.license?.spdxId ? (
            <p>
              An established open-source license is required for public crowdfunding. Connecting a
              repository does not enable pledges.
            </p>
          ) : null}
        </div>
      ) : !unconfirmed ? (
        <p className="text-sm td-muted">No repository connected.</p>
      ) : null}
      <p className="text-sm td-muted">
        A connection records repository and license facts. It does not enable automatic work, pull
        request synchronization or pledges.
      </p>
      {confirmed ? (
        <p role="status" className="text-sm">
          Repository connection saved and confirmed.
        </p>
      ) : null}
      {canConnect && !enabled ? (
        <p className="text-sm">GitHub repository connection is not configured yet.</p>
      ) : null}
      {canConnect && enabled ? (
        <div className="space-y-3">
          <p className="text-sm">
            Connect a public repository owned by your linked GitHub account. Organization
            repositories and repositories owned by other people are not supported.
          </p>
          {callbackStatus === 'connected' && !confirmed ? (
            <p role="status" className="text-sm">
              GitHub authorization finished. Choose a repository below to connect it to this
              project.
            </p>
          ) : null}
          {callbackStatus === 'cancelled' ? (
            <p role="status" className="text-sm">
              GitHub authorization was cancelled. Your saved repository is unchanged.
            </p>
          ) : null}
          {error ? (
            <p
              ref={errorRef}
              tabIndex={-1}
              role="alert"
              className="td-notice text-sm"
              data-tone="danger"
            >
              {error}
              {selectedId ? ' Your selection is still here.' : ''}
            </p>
          ) : null}
          {candidates.length > 0 ? (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label className="block text-sm" htmlFor="github-repository-choice">
                Repositories owned by your GitHub account
              </label>
              <select
                id="github-repository-choice"
                className="td-input w-full min-w-0 max-w-full"
                value={selectedId}
                disabled={pending !== null}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                <option value="">Choose a public repository</option>
                {candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id} disabled={candidate.expiresAt <= Date.now()}>
                    {candidate.fullName}
                  </option>
                ))}
              </select>
              {selectedId ? (
                <p className="break-all text-sm">
                  Selected:{' '}
                  {selectedCandidate?.fullName ??
                    'This choice is no longer listed. Find repositories again.'}
                </p>
              ) : null}
              <p className="text-sm td-muted">
                Choices expire after 10 minutes. Find repositories again if your choice expires.
              </p>
              <button
                className="td-btn td-btn-primary td-btn-sm"
                type="submit"
                disabled={!selectedCandidate || pending !== null}
              >
                {pending === 'saving' ? 'Saving repository…' : 'Connect selected repository'}
              </button>
            </form>
          ) : loaded ? (
            <p className="text-sm">
              No current repository choices. Authorize GitHub to find your public repositories, or
              update the App’s selected repositories.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              className="td-btn td-btn-sm"
              type="button"
              disabled={pending !== null}
              onClick={() => void discover()}
            >
              {pending === 'discovering' ? 'Opening GitHub…' : 'Find my repositories'}
            </button>
            <button
              className="td-btn td-btn-ghost td-btn-sm"
              type="button"
              disabled={pending !== null}
              onClick={() => void loadCandidates()}
            >
              {pending === 'loading' ? 'Loading choices…' : 'Reload choices'}
            </button>
            {installationUrl ? (
              <span className="text-sm">
                Missing a repository?{' '}
                <a
                  className="td-link text-sm"
                  href={installationUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Install or update the GitHub App
                </a>
              </span>
            ) : null}
          </div>
          {installationUrl ? (
            <p className="text-sm td-muted">
              After installing or changing repository access, return here and choose “Find my
              repositories” again.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
