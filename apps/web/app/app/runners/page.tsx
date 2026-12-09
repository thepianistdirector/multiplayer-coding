import Link from 'next/link';
import { AppNavLinks } from '../../../components/tanduna/AppNav';
import { AppFrame } from '../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../components/tanduna/LocationBar';
import { Empty } from '../../../components/tanduna/Empty';
import { StatusTag, Tag } from '../../../components/tanduna/Tag';
import { humanize } from '../../../components/tanduna/labels';
import { requireActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { listActorProjects, listPersonalRunners } from '../../../lib/scoped';

export default async function RunnersPage() {
  const user = await requireActor();
  const app = await getApp();
  const [runners, projects] = await Promise.all([listPersonalRunners(app, user.id), listActorProjects(app, user.id)]);
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );
  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'Runners' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle title="Runners" tags={<Tag tone="info">Soon</Tag>} sub="Connect a computer that runs quests for you." />
        {runners.length > 0 ? (
          <ul className="td-list mt-6">
            {runners.map((runner) => (
              <li key={runner.id} className="td-row">
                <div className="td-row-main">
                  <p className="td-row-title m-0">{runner.name}</p>
                </div>
                <div className="td-row-meta">
                  <StatusTag kind="runner" status={runner.status} />
                  <Tag tone="muted">{humanize(runner.ownership)}</Tag>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-6">
            <Empty
              title="No runners yet."
              actions={
                <Link href="/guide/work-with-your-agent" className="td-btn td-btn-sm">
                  Work with your agent
                </Link>
              }
            />
          </div>
        )}
      </main>
    </AppFrame>
  );
}
