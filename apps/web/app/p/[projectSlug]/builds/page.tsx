import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { StatusTag } from '../../../../components/tanduna/Tag';
import { plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectBuildSlots } from '../../../../lib/scoped';

export default async function BuildsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, slots, activeCount, max } = await loadOrNotFound(() =>
    listProjectBuildSlots(app, projectSlug, user?.id ?? null),
  );
  return (
    <>
      <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Build Slots' }]} />
      <main className="td-content td-content-wide">
        <ContentTitle title="Build Slots" sub={`${activeCount} of ${max} active`} />
        {slots.length > 0 ? (
          <Group id="build-slots-title" title="Slots" count={plural(slots.length, 'slot')}>
            <ul className="td-list">
              {slots.map((slot) => (
                <li key={slot.id} className="td-row">
                  <div className="td-row-main">
                    <Link href={`/p/${project.slug}/builds/${slot.id}`} className="td-row-title">
                      {slot.title}
                    </Link>
                  </div>
                  <div className="td-row-meta">
                    <StatusTag kind="slot" status={slot.status} />
                  </div>
                </li>
              ))}
            </ul>
          </Group>
        ) : (
          <div className="mt-6">
            <Empty
              title="No Build Slots yet."
              body="A slot opens when a maintainer accepts a runner's pledge on a quest, and counts toward the active limit until its work is done."
              actions={
                <Link href={`/p/${project.slug}/tasks`} className="td-btn">
                  See quests
                </Link>
              }
            />
          </div>
        )}
      </main>
    </>
  );
}
