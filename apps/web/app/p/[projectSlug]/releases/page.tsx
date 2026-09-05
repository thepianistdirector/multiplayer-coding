import { Empty } from '../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { ProjectWorkListReleases } from '../../../../components/tanduna/ProjectWorkList';
import { plural } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectReleases } from '../../../../lib/scoped';

export default async function ReleasesPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, releases } = await loadOrNotFound(() => listProjectReleases(app, projectSlug, user?.id ?? null));
  return (
    <>
      <Bar crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Releases' }]} />
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Releases"
          count={releases.length}

        />

        {releases.length > 0 ? (
          <Group id="published-releases-title" title="Published" count={plural(releases.length, 'release')}>
            <ProjectWorkListReleases slug={project.slug} releases={releases} />
          </Group>
        ) : (
          <div className="mt-6">
            <Empty
              title="No releases yet."
              body="Published versions appear here."
            />
          </div>
        )}
      </main>
    </>
  );
}
