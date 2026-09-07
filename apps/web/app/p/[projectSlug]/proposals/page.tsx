import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { Icon } from '../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Seg, ViewBar } from '../../../../components/tanduna/LocationBar';
import { formatMoment } from '../../../../components/tanduna/PollPolicy';
import { StatusDot, StatusTag } from '../../../../components/tanduna/Tag';
import { humanize, isOpenProposal, plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { isEqualWeightPolicy } from '../../../../lib/poll-form';
import { PROPOSAL_LIST_ORIENTATION } from '../../../../lib/proposal-presentation';
import { listProjectProposals, type ProposalSummary } from '../../../../lib/scoped';

type View = 'open' | 'settled' | 'all';

/** The `view` query is a display choice over the same saved rows; anything unknown reads as Open. */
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

/** One line on where the poll stands, from saved status and opening time only. */
function phaseText(proposal: ProposalSummary): string {
  switch (proposal.status) {
    case 'DRAFT':
      return 'Draft';
    case 'DISCUSSION':
      return 'In discussion';
    case 'VOTING':
      return proposal.voteOpenedAt !== null ? `Voting since ${formatMoment(proposal.voteOpenedAt)}` : 'Voting open';
    default:
      return humanize(proposal.status);
  }
}

function ProposalRows({ slug, proposals }: { slug: string; proposals: ProposalSummary[] }) {
  return (
    <ul className="td-list">
      {proposals.map((proposal) => {
        const summary = firstLine(proposal.body);
        const equal = isEqualWeightPolicy(proposal.pollPolicy);
        return (
          <li key={proposal.id} className="td-row">
            <StatusDot kind="proposal" status={proposal.status} />
            <div className="td-row-main">
              <Link href={`/p/${slug}/proposals/${proposal.id}`} className="td-row-title">
                {proposal.title}
              </Link>
              {summary ? <p className="td-row-sub">{summary}</p> : null}
              <p className="td-row-facts">
                <span>{phaseText(proposal)}</span>
                <span>{equal ? 'Equal weights' : 'Weighted ballots'}</span>
                {proposal.advisory ? <span>Recommendation saved</span> : null}
              </p>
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
  // Newest first within each group; the contract lists proposals in creation order.
  const newestFirst = [...proposals].reverse();
  const open = newestFirst.filter((proposal) => isOpenProposal(proposal.status));
  const settled = newestFirst.filter((proposal) => !isOpenProposal(proposal.status));
  const shown = view === 'open' ? open : view === 'settled' ? settled : newestFirst;
  const base = `/p/${project.slug}/proposals`;
  const newHref = `${base}/new`;

  return (
    <>
      <Bar
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Proposals' }]}
        meta={<span>{plural(proposals.length, 'proposal')}</span>}
        actions={
          user ? (
            <Link href={newHref} className="td-btn td-btn-primary td-btn-sm">
              <Icon name="plus" size={14} />
              New proposal
            </Link>
          ) : null
        }
      />
      {proposals.length > 0 ? (
        <ViewBar label="Show">
          <Seg
            label="Proposal views"
            items={[
              { label: 'Open', href: base, current: view === 'open', count: open.length },
              { label: 'Decided and closed', href: `${base}?view=settled`, current: view === 'settled', count: settled.length },
              { label: 'All', href: `${base}?view=all`, current: view === 'all', count: proposals.length },
            ]}
          />
        </ViewBar>
      ) : null}
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Proposals"
          count={proposals.length}
          sub={proposals.length > 0 ? PROPOSAL_LIST_ORIENTATION : undefined}
        />

        <div className="mt-6">
          {proposals.length === 0 ? (
            <Empty
              title="No proposals yet."
              body={
                user ? 'Propose what the project should decide next.' : 'Join the project to propose and vote.'
              }
              actions={
                user ? (
                  <Link href={newHref} className="td-btn td-btn-sm">
                    New proposal
                  </Link>
                ) : (
                  <>
                    <Link href="/auth/sign-in" className="td-btn td-btn-sm">
                      Sign in
                    </Link>
                    <Link href="/auth/sign-up" className="td-btn td-btn-ghost td-btn-sm">
                      Create account
                    </Link>
                  </>
                )
              }
            />
          ) : shown.length === 0 ? (
            <Empty
              title={view === 'open' ? 'Nothing open right now.' : 'Nothing decided or closed yet.'}
              body={
                view === 'open'
                  ? `${plural(settled.length, 'proposal')} decided or closed.`
                  : `${plural(open.length, 'proposal')} open.`
              }
              actions={
                <>
                  <Link href={view === 'open' ? `${base}?view=settled` : base} className="td-btn td-btn-sm">
                    {view === 'open' ? 'Show decided and closed' : 'Show open proposals'}
                  </Link>
                  {user && view === 'open' ? (
                    <Link href={newHref} className="td-btn td-btn-ghost td-btn-sm">
                      New proposal
                    </Link>
                  ) : null}
                </>
              }
            />
          ) : (
            <section aria-label={view === 'open' ? 'Open proposals' : view === 'settled' ? 'Decided and closed proposals' : 'All proposals'}>
              <ProposalRows slug={project.slug} proposals={shown} />
            </section>
          )}
        </div>
      </main>
    </>
  );
}
