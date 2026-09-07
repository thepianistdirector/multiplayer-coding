import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { Icon } from '../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { formatMoment } from '../../../../components/tanduna/PollPolicy';
import { StatusDot, StatusTag } from '../../../../components/tanduna/Tag';
import { plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectProposals, type ProposalSummary } from '../../../../lib/scoped';

type View = 'open' | 'settled' | 'all';

/**
 * The `view` query is a display choice over the same saved rows; anything unknown
 * reads as Open. `open` shows the current groups with History closed (open only
 * when nothing is current); `settled` shows History alone, open, with an All link
 * back; `all` shows every group with History open.
 */
function readView(raw: string | string[] | undefined): View {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === 'settled' || value === 'all' ? value : 'open';
}

function firstLine(body: string): string {
  return (
    body
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.replace(/^#{1,6}\s+|^[-*]\s+/, '').trim())
      .find((line) => line.length > 0) ?? ''
  );
}

/** Rows: state dot, title, first line of the body, the saved status, and the opening time while voting. */
function ProposalRows({ slug, proposals }: { slug: string; proposals: ProposalSummary[] }) {
  return (
    <ul className="td-list">
      {proposals.map((proposal) => {
        const summary = firstLine(proposal.body);
        return (
          <li key={proposal.id} className="td-row">
            <StatusDot kind="proposal" status={proposal.status} />
            <div className="td-row-main">
              <Link href={`/p/${slug}/proposals/${proposal.id}`} className="td-row-title">
                {proposal.title}
              </Link>
              {summary ? <p className="td-row-sub">{summary}</p> : null}
              {proposal.status === 'VOTING' && proposal.voteOpenedAt !== null ? (
                <p className="td-row-facts">
                  <span>Since {formatMoment(proposal.voteOpenedAt)}</span>
                </p>
              ) : null}
            </div>
            <div className="td-row-meta">
              <StatusTag kind="proposal" status={proposal.status} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Proposals, laid out by where a person can act: Voting first, Discussion next,
 * unsent Drafts with their own label, then everything decided, deferred,
 * superseded or cancelled inside a History disclosure. No section is rendered
 * for a count of zero.
 */
export default async function ProposalsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug } = await params;
  const query = await searchParams;
  const view = readView(query.view);
  const user = await currentActor();
  const app = await getApp();
  const { project, proposals } = await loadOrNotFound(() => listProjectProposals(app, projectSlug, user?.id ?? null));
  // Same capability the creation page checks; a viewer without it gets no button.
  const canCreate = user ? (await app.capabilitiesFor(user.id, project)).has('proposal.create') : false;
  // Newest first within each group; the contract lists proposals in creation order.
  const newestFirst = [...proposals].reverse();
  const voting = newestFirst.filter((proposal) => proposal.status === 'VOTING');
  const discussion = newestFirst.filter((proposal) => proposal.status === 'DISCUSSION');
  const drafts = newestFirst.filter((proposal) => proposal.status === 'DRAFT');
  const history = newestFirst.filter(
    (proposal) => proposal.status !== 'VOTING' && proposal.status !== 'DISCUSSION' && proposal.status !== 'DRAFT',
  );
  const nothingCurrent = voting.length === 0 && discussion.length === 0 && drafts.length === 0;
  const showCurrent = view !== 'settled';
  const historyOpen = history.length > 0 && (view !== 'open' || nothingCurrent);
  const base = `/p/${project.slug}/proposals`;
  const newHref = `${base}/new`;
  const newButton = (
    <Link href={newHref} className="td-btn td-btn-primary td-btn-sm">
      <Icon name="plus" size={14} />
      New
    </Link>
  );
  const historyRows = history.length > 0 ? (
    <details className={showCurrent && !nothingCurrent ? 'td-details mt-6' : 'td-details mt-3'} open={historyOpen || undefined}>
      <summary>
        History <span className="td-details-note">{history.length}</span>
      </summary>
      <section aria-label="History" className="td-details-body">
        <ProposalRows slug={project.slug} proposals={history} />
      </section>
    </details>
  ) : null;

  return (
    <>
      <Bar
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Proposals' }]}
        meta={<span>{plural(proposals.length, 'proposal')}</span>}
        actions={canCreate ? newButton : null}
      />
      <main className="td-content td-content-wide">
        <ContentTitle title="Proposals" />

        <div className="mt-6">
          {proposals.length === 0 ? (
            <Empty title="No proposals yet." />
          ) : !showCurrent ? (
            <>
              {/* Saved settled view: history only, with one word back to everything. */}
              <p className="td-more !mt-0">
                <Link href={`${base}?view=all`} className="td-link">All</Link>
              </p>
              {historyRows ?? <Empty title="No history yet." />}
            </>
          ) : (
            <>
              {voting.length > 0 ? (
                <Group id="voting-title" title="Voting" count={voting.length} flush>
                  <ProposalRows slug={project.slug} proposals={voting} />
                </Group>
              ) : null}
              {discussion.length > 0 ? (
                <Group id="discussion-title" title="Discussion" count={discussion.length} flush={voting.length === 0}>
                  <ProposalRows slug={project.slug} proposals={discussion} />
                </Group>
              ) : null}
              {drafts.length > 0 ? (
                <Group id="drafts-title" title="Drafts" count={drafts.length} flush={voting.length === 0 && discussion.length === 0}>
                  <ProposalRows slug={project.slug} proposals={drafts} />
                </Group>
              ) : null}
              {nothingCurrent ? <p className="td-more !mt-0">Nothing open.</p> : null}
              {historyRows}
            </>
          )}
        </div>
      </main>
    </>
  );
}
