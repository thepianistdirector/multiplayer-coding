import Link from 'next/link';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group } from '../../../../../components/tanduna/LocationBar';
import { StatusTag } from '../../../../../components/tanduna/Tag';
import { plural } from '../../../../../components/tanduna/labels';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedBuildSlotView } from '../../../../../lib/scoped';
import { taskWorkStatus } from '../../../../../lib/task-work-status';

export default async function SlotPage({
  params,
}: {
  params: Promise<{ projectSlug: string; buildSlotId: string }>;
}) {
  const { projectSlug, buildSlotId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, slot, task, runs } = await loadOrNotFound(() =>
    getScopedBuildSlotView(app, projectSlug, buildSlotId, user?.id ?? null),
  );
  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: 'Build Slots', href: `/p/${project.slug}/builds` },
          { label: slot.title },
        ]}
      />
      <main className="td-content td-content-wide">
        <ContentTitle title={slot.title} tags={<StatusTag kind="slot" status={slot.status} />} />
        <Group id="slot-task-title" title="Quest">
          {task ? (
            <ul className="td-list">
              <li className="td-row">
                <div className="td-row-main">
                  <Link href={`/p/${project.slug}/tasks/${task.id}`} className="td-row-title">
                    {task.title}
                  </Link>
                </div>
                <div className="td-row-meta">
                  <StatusTag kind="task" status={taskWorkStatus(task.status, task.publication)} />
                </div>
              </li>
            </ul>
          ) : (
            <Empty align="start" title="No quest bound yet." />
          )}
        </Group>
        <Group id="slot-runs-title" title="Runs" {...(runs.length > 0 ? { count: plural(runs.length, 'run') } : {})}>
          {runs.length > 0 ? (
            <ul className="td-list">
              {runs.map((run) => (
                <li key={run.id} className="td-row">
                  <div className="td-row-main">
                    <Link href={`/p/${project.slug}/runs/${run.id}`} className="td-row-title font-mono">
                      {run.branch ?? 'No branch yet'}
                    </Link>
                  </div>
                  <div className="td-row-meta">
                    <StatusTag kind="run" status={run.status} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty align="start" title="No runs yet." />
          )}
        </Group>
      </main>
    </>
  );
}
