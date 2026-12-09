import { Empty } from '../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { ProjectWorkListPulls } from '../../../../components/tanduna/ProjectWorkList';
import { ReviewQueue } from '../../../../components/tanduna/ReviewQueue';
import { plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectPulls } from '../../../../lib/scoped';

export default async function PullsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, pulls } = await loadOrNotFound(() => listProjectPulls(app, projectSlug, user?.id ?? null));
  // The review queue is for maintainers; anyone else sees the page as before.
  const maintainer = user ? (await app.capabilitiesFor(user.id, project)).has('task.create') : false;
  const queue = user && maintainer ? await app.listReviewQueue(user.id, project.slug) : null;
  const open = pulls.filter((pull) => pull.state.toUpperCase() === 'OPEN');
  const settled = pulls.filter((pull) => ['MERGED', 'CLOSED'].includes(pull.state.toUpperCase()));
  const other = pulls.filter((pull) => !['OPEN', 'MERGED', 'CLOSED'].includes(pull.state.toUpperCase()));

  return (
    <>
      <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Pull requests' }]} />
      <main className="td-content td-content-wide">
        {/* With the review queue shown, the title counts nothing: the queue and the runner list count themselves. */}
        <ContentTitle title="Pull requests" {...(queue ? {} : { count: pulls.length })} />

        {queue ? <ReviewQueue slug={project.slug} items={queue} now={Date.now()} /> : null}

        {pulls.length === 0 ? (
          <div className="mt-6">
            <Empty
              title={queue ? 'No runner pull requests yet.' : 'No pull requests yet.'}
              body="Draft pull requests that runners open for this project's quests appear here. Gauntlet checks show on each quest's page."
            />
          </div>
        ) : (
          <>
            <Group id="open-pulls-title" title="Open" count={plural(open.length, 'pull request')}>
              {open.length > 0 ? (
                <ProjectWorkListPulls slug={project.slug} repositoryPathId={project.id} pulls={open} />
              ) : (
                <Empty title="No open pull requests." />
              )}
            </Group>

            {other.length > 0 ? <Group id="other-pulls-title" title="Other" count={plural(other.length, 'pull request')}><ProjectWorkListPulls slug={project.slug} repositoryPathId={project.id} pulls={other} /></Group> : null}
            {settled.length > 0 ? (
              <Group id="settled-pulls-title" title="Merged and closed" count={plural(settled.length, 'pull request')}>
                <ProjectWorkListPulls slug={project.slug} repositoryPathId={project.id} pulls={settled} />
              </Group>
            ) : null}
          </>
        )}
      </main>
    </>
  );
}
