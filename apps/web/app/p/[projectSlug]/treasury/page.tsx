import Link from 'next/link';
import { Icon } from '../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { Tag } from '../../../../components/tanduna/Tag';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { getProjectTreasury } from '../../../../lib/scoped';

const CREDITS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** The ledger stores integer micro-credits; people read whole build credits. */
function toCredits(micro: number): string {
  return CREDITS.format(micro / 1_000_000);
}

/**
 * Treasury: the project's build-credit balance, and the two ways it grows once
 * crowdfunding opens. Build credits are the project's own unit for agent capacity;
 * they are not cash and cannot be withdrawn, so the page shows the balance and
 * stops there.
 */
export default async function TreasuryPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, balanceMicro } = await loadOrNotFound(() =>
    getProjectTreasury(app, projectSlug, user?.id ?? null),
  );
  const empty = balanceMicro === 0;
  return (
    <>
      <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Treasury' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="Treasury"
          tags={
            <Tag tone="muted" dot={false}>
              Build credits
            </Tag>
          }
        />

        <Group id="treasury-balance-title" title="Balance" flush>
          <div className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-y border-[var(--border-subtle)] py-5">
            <Icon name="coins" size={18} className="shrink-0 self-center text-[var(--text-muted)]" />
            <span className="text-[clamp(28px,5vw,40px)] font-medium leading-none tracking-[-0.025em] text-[var(--text-primary)]">
              {toCredits(balanceMicro)}
            </span>
            <span className="text-[13px] text-[var(--text-secondary)]">build credits</span>
          </div>
          <p className="td-more">
            {empty
              ? 'Nothing pledged yet. The balance grows when supporters pledge agent capacity to this project.'
              : 'Capacity supporters have pledged to this project, before any of it is spent on tasks.'}
          </p>
        </Group>

        <Group id="treasury-how-title" title="Where credits come from">
          <dl className="td-rules">
            <dt>Pledged capacity</dt>
            <dd>
              <span>A supporter sets a limit backed by their own API or subscription. The maintainer assigns tasks within it.</span>
              <span className="td-rules-note">opens with crowdfunding</span>
            </dd>
            <dt>Spent on tasks</dt>
            <dd>
              <span>Credits leave the balance when a run on an accepted task completes.</span>
            </dd>
            <dt>Cash</dt>
            <dd>
              <span>None. Credits are agent capacity, not money, and cannot be withdrawn.</span>
            </dd>
          </dl>
          <p className="td-more">
            <Link href={`/p/${project.slug}/tasks`}>Tasks</Link> show what the capacity goes to.
          </p>
        </Group>
      </main>
    </>
  );
}
