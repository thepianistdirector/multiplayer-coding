import Link from 'next/link';
import { Avatar } from '../../../components/tanduna/Avatar';
import { Empty } from '../../../components/tanduna/Empty';
import { SiteFrame } from '../../../components/tanduna/Frame';
import { Icon } from '../../../components/tanduna/Icon';
import { ContentTitle, Group } from '../../../components/tanduna/LocationBar';
import { ProjectListItem } from '../../../components/tanduna/ProjectListItem';
import { Tag } from '../../../components/tanduna/Tag';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { getPublicProfile } from '../../../lib/scoped';

export default async function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const user = await currentActor();
  const app = await getApp();
  const profile = await loadOrNotFound(() => getPublicProfile(app, username));
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;

  return (
    <SiteFrame viewer={viewer}>
      <main className="td-page">
        <nav aria-label="Breadcrumb">
          <ol className="td-crumbs -ml-1.5">
            <li>
              <Link href="/explore">Explore</Link>
            </li>
            <li>
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <span aria-current="page">@{profile.username}</span>
            </li>
          </ol>
        </nav>

        <header className="mt-4 flex flex-wrap items-start gap-3">
          <Avatar name={profile.displayName} />
          <div className="min-w-0 flex-1">
            <ContentTitle
              title={profile.displayName}
              sub={
                <>
                  <span className="font-mono">@{profile.username}</span>
                  {profile.bio.trim() ? (
                    <span className="mt-3 block whitespace-pre-wrap text-[var(--text-secondary)]">{profile.bio}</span>
                  ) : null}
                </>
              }
              tags={user?.username === profile.username ? <Tag tone="accent">Your profile</Tag> : undefined}
            />
          </div>
        </header>

        <Group id="public-projects-title" title="Public projects" count={profile.projects.length}>
          {profile.projects.length > 0 ? (
            <ul className="td-list">
              {profile.projects.map((project) => (
                <ProjectListItem key={project.id} project={project} href={`/projects/${project.slug}`} />
              ))}
            </ul>
          ) : (
            <Empty
              title="No public projects to show."
              body={`${profile.displayName} does not have a publicly listed project on this profile.`}
            />
          )}
        </Group>
      </main>
    </SiteFrame>
  );
}
