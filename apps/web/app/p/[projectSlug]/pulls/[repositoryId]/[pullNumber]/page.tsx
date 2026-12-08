import Link from 'next/link';
import { Empty } from '../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group, Seg, ViewBar } from '../../../../../../components/tanduna/LocationBar';
import { pullStateTone } from '../../../../../../components/tanduna/ProjectWorkList';
import { Tag } from '../../../../../../components/tanduna/Tag';
import { humanize } from '../../../../../../components/tanduna/labels';
import { currentActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { getScopedPullView } from '../../../../../../lib/scoped';

const TABS = ['conversation', 'commits', 'checks', 'files', 'evidence'] as const;

export default async function PullPage({
  params,
  searchParams,
}: {
  params: Promise<{ pullNumber: string; projectSlug: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { pullNumber, projectSlug } = await params;
  const requested = (await searchParams).tab;
  // A repeated or unknown ?tab= falls back to the conversation view.
  const tab = TABS.find((item) => item === requested) ?? 'conversation';
  const user = await currentActor();
  const app = await getApp();
  const { project, pull, run, events } = await loadOrNotFound(() =>
    getScopedPullView(app, projectSlug, pullNumber, user?.id ?? null),
  );
  const base = `/p/${project.slug}`;
  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: base },
          { label: 'Pull requests', href: `${base}/pulls` },
          { label: `#${pull.number}` },
        ]}
      />
      <ViewBar>
        <Seg
          label="Pull request views"
          items={TABS.map((item) => ({
            label: humanize(item),
            href: `${base}/pulls/${project.id}/${pull.number}?tab=${item}`,
            current: tab === item,
          }))}
        />
      </ViewBar>
      <main className="td-content td-content-wide min-w-0 break-words">
        <ContentTitle
          title={`#${pull.number} ${pull.title}`}
          tags={
            <>
              <Tag tone={pullStateTone(pull.state)}>{humanize(pull.state)}</Tag>
              <Tag tone={pull.draft ? 'accent' : 'neutral'}>{pull.draft ? 'Draft' : 'Ready'}</Tag>
            </>
          }
          actions={
            <a href={pull.htmlUrl} className="td-btn td-btn-sm" target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          }
        />
        {tab === 'evidence' ? (
          <Group id="pull-evidence-title" title="Evidence" count={events.length}>
            {events.length > 0 ? (
              <ol className="td-list">
                {events.map((event) => (
                  <li key={event.id} className="td-row items-start">
                    <span className="td-group-count shrink-0 font-mono">{event.seq}</span>
                    <div className="td-row-main min-w-0">
                      <p className="td-row-title">{humanize(event.type)}</p>
                      <p className="m-0 min-w-0 whitespace-pre-wrap break-all font-mono text-[12.5px] text-[var(--text-secondary)]">
                        {event.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty align="start" title="No runner evidence yet." />
            )}
          </Group>
        ) : (
          <div className="td-sub mt-6">
            {tab === 'conversation' ? (
              <p>Review and merge stay on GitHub. Tanduna shows the saved source-control record.</p>
            ) : tab === 'commits' ? (
              <p className="font-mono">{run?.branch ?? 'No runner branch yet.'}</p>
            ) : tab === 'checks' ? (
              <p>Simulated check: {run?.status === 'COMPLETED' ? 'success' : 'pending'}.</p>
            ) : (
              <p>
                <a href={pull.htmlUrl} className="td-link" target="_blank" rel="noopener noreferrer">
                  View changed files and the diff on GitHub
                </a>
                .
              </p>
            )}
          </div>
        )}
        {run ? (
          <p className="mt-6">
            <Link href={`${base}/runs/${run.id}`} className="td-link">
              Open Build Room
            </Link>
          </p>
        ) : null}
      </main>
    </>
  );
}
