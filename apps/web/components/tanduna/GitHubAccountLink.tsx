'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Links the signed-in person's GitHub account to Tanduna. The Gauntlet's Claim check compares a
 * pull request's author with the GitHub account linked by the person who holds the quest's claim,
 * so contributors who never connect a repository still need this link.
 */
export function GitHubAccountLink({
  login,
  enabled,
  callbackStatus,
}: {
  login: string | null;
  enabled: boolean;
  callbackStatus: string | null;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const link = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const response = await fetch('/api/v1/github/connections/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ purpose: 'identity' }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error?.message || 'GitHub authorization could not start. Try again.');
      if (typeof body?.authorizationUrl !== 'string') throw new Error('GitHub authorization could not start. Try again.');
      window.location.assign(body.authorizationUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'GitHub authorization could not start. Try again.');
      busy.current = false;
      setPending(false);
    }
  };

  return (
    <div className="space-y-3 pt-1">
      <p className="text-sm text-[var(--text-secondary)]">
        The Gauntlet checks that a quest’s pull request was opened by the person holding its claim, through this account.
        Merged quest pull requests that pass the Gauntlet appear on your public profile while the project is public and
        the quest is published.
      </p>
      {login ? (
        <p className="text-sm">
          Linked as{' '}
          <a href={`https://github.com/${encodeURIComponent(login)}`} rel="nofollow noreferrer" className="td-link font-mono">
            @{login}
          </a>
        </p>
      ) : enabled ? (
        <>
          <p className="text-sm">Not linked yet.</p>
          <button type="button" className="td-btn td-btn-sm" onClick={link} disabled={pending} aria-busy={pending}>
            {pending ? 'Opening GitHub…' : 'Link GitHub account'}
          </button>
        </>
      ) : (
        <p className="text-sm">GitHub linking is not configured on this server.</p>
      )}
      {callbackStatus === 'connected' && login ? (
        <p role="status" className="text-sm">
          GitHub account linked.
        </p>
      ) : null}
      {callbackStatus === 'cancelled' ? (
        <p role="status" className="text-sm">
          Authorization cancelled. Nothing was linked.
        </p>
      ) : null}
      {error ? (
        <p ref={errorRef} tabIndex={-1} role="alert" className="td-notice text-sm" data-tone="danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
