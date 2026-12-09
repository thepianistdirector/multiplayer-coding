'use client';

import Link from 'next/link';
import type { TaskSupersession } from '@multiplayer/server';

export function TaskSupersessionNotice({
  slug,
  supersession,
}: {
  slug: string;
  supersession: TaskSupersession | null | undefined;
}) {
  if (!supersession) return null;
  const at = new Date(supersession.createdAt).toISOString();
  return (
    <section
      aria-label="Quest supersession"
      className="td-notice my-4 min-w-0 [overflow-wrap:anywhere]"
    >
      <p>
        <strong>Superseded · Not completed</strong>
      </p>
      <p>
        Replacement plan:{' '}
        <Link
          className="underline underline-offset-2 hover:text-[var(--accent-primary)]"
          href={`/p/${slug}/proposals/${supersession.replacementProposalId}`}
        >
          {supersession.replacementPlanTitle}
        </Link>
      </p>
      <p className="whitespace-pre-wrap">{supersession.reason}</p>
      <p className="td-hint">
        Recorded by {supersession.createdBy} ·{' '}
        <time dateTime={at}>
          {at.replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC')}
        </time>
      </p>
      <p>
        This closes planning and excludes new claims. The original instructions remain here as
        history; the publication section below says whether they were reviewed.
      </p>
    </section>
  );
}
