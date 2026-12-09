import React from 'react';
import Link from 'next/link';
import type { ProjectNeedView } from '@multiplayer/server';
import { needLabel } from '../../lib/project-needs-form';

/** Only authoritative saved destinations become links. A bounded sample is never a total. */
export function DiscoveryNeeds({
  needs,
  slug,
  count,
  more = false,
}: {
  needs: ProjectNeedView[];
  slug: string;
  count?: number;
  more?: boolean;
}) {
  if (!needs.length) return null;
  return (
    <section
      className="mt-5 min-w-0 border-t border-[var(--border-default)] pt-4 [overflow-wrap:anywhere]"
      aria-label="Open needs"
    >
      <h3 className="text-sm font-semibold">
        Needs{count !== undefined ? ` · ${count} open` : ''}
      </h3>
      <ul className="mt-3 grid min-w-0 gap-4">
        {needs.map((need) => (
          <li key={need.id} className="min-w-0 text-sm">
            <p className="text-[12px] text-[var(--text-muted)]">{needLabel(need.content.kind)}</p>
            <p className="mt-1">
              {need.destinationAvailable && need.destinationUrl ? (
                <Link className="underline underline-offset-4" href={need.destinationUrl}>
                  {need.content.summary}
                </Link>
              ) : (
                need.content.summary
              )}
            </p>
            {need.content.skills.length ? (
              <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                {need.content.skills.join(' · ')}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {more || (count !== undefined && count > needs.length) ? (
        <Link
          className="mt-3 inline-block text-sm underline underline-offset-4"
          href={`/p/${slug}/needs`}
        >
          View all open needs
        </Link>
      ) : null}
    </section>
  );
}
