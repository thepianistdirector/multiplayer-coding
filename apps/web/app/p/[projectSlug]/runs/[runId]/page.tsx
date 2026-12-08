import { Empty } from '../../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group, Seg, ViewBar } from '../../../../../components/tanduna/LocationBar';
import { StatusTag } from '../../../../../components/tanduna/Tag';
import { humanize } from '../../../../../components/tanduna/labels';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedRunView } from '../../../../../lib/scoped';
import { cancelRun } from './actions';

const TABS = ['activity', 'diff', 'preview', 'tests', 'logs', 'checkpoints'] as const;

export default async function RunPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; runId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { projectSlug, runId } = await params;
  const requested = (await searchParams).tab;
  // A repeated or unknown ?tab= falls back to the activity view.
  const tab = TABS.find((item) => item === requested) ?? 'activity';
  const user = await currentActor();
  const app = await getApp();
  const { project, run, events, pull, task, canCancel } = await loadOrNotFound(() =>
    getScopedRunView(app, projectSlug, runId, user?.id ?? null),
  );
  const visible =
    tab === 'checkpoints'
      ? events.filter((event) => event.type === 'checkpoint')
      : tab === 'tests'
        ? events.filter((event) => event.type === 'tests')
        : events;
  const base = `/p/${project.slug}`;
  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: base },
          ...(task ? [{ label: task.title, href: `${base}/tasks/${task.id}` }] : []),
          { label: 'Build Room' },
        ]}
      />
      <ViewBar>
        <Seg
          label="Run views"
          items={TABS.map((item) => ({
            label: humanize(item),
            href: `${base}/runs/${run.id}?tab=${item}`,
            current: tab === item,
          }))}
        />
      </ViewBar>
      <main className="td-content td-content-wide min-w-0 break-words">
        <ContentTitle
          title="Build Room"
          tags={<StatusTag kind="run" status={run.status} />}
          sub={<span className="font-mono">{run.branch ?? 'No branch yet'}</span>}
          actions={
            canCancel && run.status !== 'COMPLETED' && run.status !== 'CANCELLED' ? (
              <form action={cancelRun}>
                <input type="hidden" name="runId" value={run.id} />
                <input type="hidden" name="slug" value={projectSlug} />
                <button className="td-btn td-btn-sm td-btn-danger">Cancel run</button>
              </form>
            ) : null
          }
        />
        {tab === 'diff' ? (
          <p className="td-sub mt-6">
            Diff is hosted on GitHub. Branch {run.branch ?? 'is not created yet'}. Auto-merge is disabled.
          </p>
        ) : tab === 'preview' ? (
          <p className="td-sub mt-6">Preview URLs attach when the runner publishes an artifact.</p>
        ) : (
          <Group id="run-events-title" title={humanize(tab)} count={visible.length}>
            {visible.length > 0 ? (
              <ol className="td-list">
                {visible.map((event) => (
                  <li key={event.id} className="td-row items-start">
                    <span className="td-group-count shrink-0 font-mono">{event.seq}</span>
                    <div className="td-row-main min-w-0">
                      <p className="td-row-title">{humanize(event.type)}</p>
                      <p className="m-0 min-w-0 whitespace-pre-wrap break-all font-mono text-[12.5px] text-[var(--text-secondary)]">{event.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty align="start" title={`No ${tab} events yet.`} />
            )}
          </Group>
        )}
        {pull ? (
          <p className="td-sub mt-6">
            <a href={`${base}/pulls/${run.projectId}/${pull.number}`} className="td-link">
              Draft PR #{pull.number}
            </a>{' '}
            opened. Auto-merge is disabled.
          </p>
        ) : null}
      </main>
    </>
  );
}
