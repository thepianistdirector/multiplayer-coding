import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isDefaultBio } from '@multiplayer/server';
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
import { PROFILE_SETTINGS_PATH, safeLinkHref } from '../../../lib/profile-form';
import { getPublicProfile } from '../../../lib/scoped';

export default async function ProfilePage({ params, searchParams }: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ userId?: string | string[] }>;
}) {
  const { username } = await params;
  const { userId: expectedUserId } = await searchParams;
  if (expectedUserId !== undefined && (
    typeof expectedUserId !== 'string' || !expectedUserId.trim() ||
    expectedUserId.length > 300 || expectedUserId.includes('\0')
  )) notFound();
  const user = await currentActor();
  const app = await getApp();
  const profile = await loadOrNotFound(() => getPublicProfile(app, username, expectedUserId));
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const own = user?.username === profile.username;
  // The bio an account starts with ("Name on Tanduna") was not written by the person, like empty skills and links.
  const bio = [profile.displayName, profile.username].some((name) => isDefaultBio(profile.bio, name)) ? '' : profile.bio.trim();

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
                  {bio ? (
                    <span className="mt-3 block whitespace-pre-wrap text-[var(--text-secondary)]">{profile.bio}</span>
                  ) : null}
                </>
              }
              tags={own ? <Tag tone="accent">Your profile</Tag> : undefined}
              actions={
                own ? (
                  <Link href={PROFILE_SETTINGS_PATH} className="td-btn td-btn-sm">
                    Edit
                  </Link>
                ) : undefined
              }
            />
          </div>
        </header>

        {/* Skills and links are optional; a visitor sees the sections only when the person filled them in. */}
        {profile.skills.length > 0 ? (
        <Group id="skills-title" title="Skills" count={profile.skills.length}>
            <ul className="td-tags m-0 list-none p-0 pt-1">
              {profile.skills.map((skill) => (
                <li
                  key={skill.id}
                  className="td-tag h-auto whitespace-normal py-1 leading-snug [overflow-wrap:anywhere]"
                  data-dot="false"
                >
                  {skill.name}
                </li>
              ))}
            </ul>
        </Group>
        ) : null}

        {profile.links.length > 0 ? (
        <Group id="links-title" title="Links" count={profile.links.length}>
            <ul className="td-list">
              {profile.links.map((link) => {
                const href = safeLinkHref(link.url);
                return (
                  <li key={link.id} className="td-row">
                    <Icon name="external" className="shrink-0 text-[var(--text-muted)]" />
                    <div className="td-row-main">
                      {href ? (
                        <a href={href} rel="nofollow noreferrer" className="td-row-title">
                          {link.label}
                          <span className="sr-only"> (external link)</span>
                        </a>
                      ) : (
                        <span className="td-row-title">{link.label}</span>
                      )}
                      <p className="m-0 break-all text-[12.5px] text-[var(--text-secondary)]">{link.url}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
        </Group>
        ) : null}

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
