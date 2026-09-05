import Link from 'next/link';
import { Empty } from '../../../../../components/tanduna/Empty';
import { SiteFrame } from '../../../../../components/tanduna/Frame';
import { Icon } from '../../../../../components/tanduna/Icon';
import { ContentTitle } from '../../../../../components/tanduna/LocationBar';
import { Tag } from '../../../../../components/tanduna/Tag';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedRelease } from '../../../../../lib/scoped';

export default async function ReleasePage({
  params,
}: {
  params: Promise<{ projectSlug: string; releaseId: string }>;
}) {
  const { projectSlug, releaseId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, release } = await loadOrNotFound(() =>
    getScopedRelease(app, projectSlug, releaseId, user?.id ?? null),
  );
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;

  return (
    <SiteFrame viewer={viewer}>
      <main className="td-page">
        <nav aria-label="Breadcrumb">
          <ol className="td-crumbs -ml-1.5">
            <li>
              <Link href="/explore">Explore</Link>
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
            </li>
            <li>
              <Link href={`/projects/${project.slug}`}>{project.name}</Link>
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
            </li>
            <li>
              <span className="td-crumb-current" aria-current="page" title={release.title}>
                {release.title}
              </span>
            </li>
          </ol>
        </nav>

        <div className="mt-4">
          <ContentTitle
            title={release.title}
            sub={`Release from ${project.name}.`}
            tags={
              <>
                <Tag dot={false}>Release</Tag>
                <Tag dot={false}>{release.tag}</Tag>
              </>
            }
            actions={
              <Link href={`/projects/${project.slug}`} className="td-btn">
                View project
              </Link>
            }
          />
        </div>

        <section className="mt-8 max-w-[760px] border-t border-[var(--border-subtle)] pt-6" aria-label="Release notes">
          {release.body ? (
            <p className="m-0 whitespace-pre-wrap break-words text-[14px] leading-7 text-[var(--text-body)] [overflow-wrap:anywhere]">
              {release.body}
            </p>
          ) : (
            <Empty title="No release notes were provided." />
          )}
        </section>
      </main>
    </SiteFrame>
  );
}
