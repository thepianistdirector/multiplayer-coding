'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  continueCreationReturn,
  sessionStorageOrNull,
  type CreationReturnStatus,
} from '../../lib/project-creation-return';

/**
 * Where a GitHub callback for a project creation continues. The callback lands on
 * the personal New route (or the connection error page) with the OAuth state as
 * `attempt`; this component reads the closed per-tab record stored under exactly
 * that state before the window left, checks it is for the current actor, coherent
 * and live, confirms the draft is in place under its canonical key, and replaces
 * the location with the New route carrying the
 * callback status. The attempt is not forwarded and grants nothing; the
 * destination's server reads decide what is shown there.
 *
 * A null `attempt` is a callback whose marker was present but unusable; it fails
 * closed at once. Anything missing, malformed, stale, incoherent, for another
 * actor, or a storage that refuses access or drops the draft, also fails closed:
 * a generic message and a safe way back, never the personal form, never a
 * navigation without the draft. With `fallback`, that content is shown instead
 * while resolving and on failure, so a page that already has a generic answer
 * keeps it. The record is left in place; the destination form prunes expired
 * records and removes its own after a confirmed creation, so a reload or a second
 * effect run cannot destroy a valid continuation.
 */
export function ProjectCreationReturn({
  attempt,
  status,
  actorId,
  backHref = '/me',
  fallback,
}: {
  attempt: string | null;
  status: CreationReturnStatus;
  actorId: string;
  backHref?: string;
  fallback?: ReactNode;
}) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<'resolving' | 'failed'>(attempt === null ? 'failed' : 'resolving');

  useEffect(() => {
    if (attempt === null) return;
    const resolution = continueCreationReturn(sessionStorageOrNull(), { attempt, status, actorId });
    if (resolution.kind !== 'continue') {
      setOutcome('failed');
      return;
    }
    router.replace(resolution.href);
  }, [attempt, status, actorId, router]);

  if (fallback !== undefined) return <>{fallback}</>;
  if (outcome === 'failed') {
    return (
      <div role="alert" className="td-notice mt-6" data-tone="danger">
        <p className="font-medium text-[var(--text-primary)]">This form could not be reopened.</p>
        <p>Return to your projects to check what was saved.</p>
        <div className="td-form-actions mt-1">
          <Link href={backHref} className="td-btn td-btn-sm">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }
  return <p role="status" className="td-notice mt-6">Checking your saved form…</p>;
}
