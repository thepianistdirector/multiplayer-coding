import Link from 'next/link';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectProposals } from '../../../../lib/scoped';

export default async function ProposalsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { proposals } = await loadOrNotFound(() => listProjectProposals(app, projectSlug, user?.id ?? null));
  return (
    <main className="p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Proposals</h1>
          <p className="text-[var(--text-secondary)]">
            Votes determine attention. Pledges demonstrate commitment. Maintainers determine acceptance.
          </p>
        </div>
        {user ? (
          <Link
            href={`/p/${projectSlug}/proposals/new`}
            className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white"
          >
            New proposal
          </Link>
        ) : null}
      </div>
      {proposals.length === 0 ? (
        <p className="mt-6 text-[var(--text-muted)]">No proposals yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--border-subtle)] rounded-panel border border-[var(--border-subtle)]">
          {proposals.map((proposal) => (
            <li key={proposal.id} className="flex items-center justify-between px-4 py-3">
              <Link href={`/p/${projectSlug}/proposals/${proposal.id}`}>{proposal.title}</Link>
              <span className="text-xs text-[var(--text-muted)]">{proposal.status}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
