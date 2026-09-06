import Link from 'next/link';
import { FollowedProjects } from '../../components/tanduna/FollowedProjects';
import { AppNavLinks } from '../../components/tanduna/AppNav';
import { Empty } from '../../components/tanduna/Empty';
import { AppFrame, SiteFrame } from '../../components/tanduna/Frame';
import { Icon } from '../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../components/tanduna/LocationBar';
import { ProjectListItem } from '../../components/tanduna/ProjectListItem';
import { StatusTag, Tag } from '../../components/tanduna/Tag';
import { formatDate, humanize, isPublicProject } from '../../components/tanduna/labels';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { loadFollowedProjectPublications } from '../../lib/followed-project-publications';
import { listActorProjects, listPersonalRunners } from '../../lib/scoped';

export default async function AppHome() {
  const user = await currentActor();
  const app = await getApp();
  if (!user) {
    return (
      <SiteFrame viewer={null}>
        <main className="td-page">
          <div className="max-w-lg">
            <h1 className="td-title !text-[24px] !leading-[30px]">Sign in to see your home</h1>
            <p className="td-sub">
              Your projects, followed projects and inbox are here. Public projects can be read without an account.
            </p>
            <div className="td-form-actions mt-5">
              <Link href="/auth/sign-in" className="td-btn td-btn-primary">
                Sign in
              </Link>
              <Link href="/explore" className="td-btn">
                Explore projects
              </Link>
            </div>
          </div>
        </main>
      </SiteFrame>
    );
  }

  const [projects, inbox, runners, followedProjects] = await Promise.all([
    listActorProjects(app, user.id),
    app.inbox(user.id),
    listPersonalRunners(app, user.id),
    app.listFollowedPublicProjects(user.id),
  ]);
  const followedPublications = await loadFollowedProjectPublications(app, followedProjects, user.id);
  const activeInbox = inbox.filter((item) => item.archivedAt == null);
  const unread = activeInbox.filter((item) => !item.read).length;
  const recent = [...activeInbox].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
  const viewer = { displayName: user.displayName, username: user.username };
  const navProjects = projects.map((project) => ({
    slug: project.slug,
    name: project.name,
    visibility: project.visibility,
  }));
  const nav = <AppNavLinks projects={navProjects} isJamHost={user.isJamHost} viewer={viewer} />;
  // Public projects anyone can read come first; unlisted and private ones stay listed as what they are.
  const publicProjects = projects.filter((project) => isPublicProject(project));
  const otherProjects = projects.filter((project) => !isPublicProject(project));

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar
        crumbs={[{ label: 'Home' }]}
        actions={
          <>
            <Link href="/explore" className="td-btn td-btn-ghost td-btn-sm">
              <Icon name="compass" size={14} />
              Explore projects
            </Link>
            <Link href="/app/projects/new" className="td-btn td-btn-sm">
              <Icon name="plus" size={14} />
              New project
            </Link>
          </>
        }
      />
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Home"
          sub={`Signed in as ${user.displayName}.`}
        />

        <Group
          id="projects-title"
          title="Your public projects"
          count={publicProjects.length}
          href="/explore"
          hrefLabel="Explore projects"
        >
          {publicProjects.length > 0 ? (
            <ul className="td-list">
              {publicProjects.map((project) => (
                <ProjectListItem key={project.id} project={project} href={`/p/${project.slug}`} />
              ))}
            </ul>
          ) : (
            <Empty
              title="You are not in a public project yet."
              body="Join one from Explore, or start your own."
              actions={
                <>
                  <Link href="/explore" className="td-btn td-btn-sm td-btn-primary">
                    Explore projects
                  </Link>
                  <Link href="/app/projects/new" className="td-btn td-btn-sm">
                    New project
                  </Link>
                </>
              }
            />
          )}
        </Group>

        {otherProjects.length > 0 ? (
          <Group id="other-projects-title" title="Unlisted and private projects" count={otherProjects.length}>
            <ul className="td-list">
              {otherProjects.map((project) => (
                <ProjectListItem key={project.id} project={project} href={`/p/${project.slug}`} />
              ))}
            </ul>
          </Group>
        ) : null}

        <FollowedProjects projects={followedProjects} publications={followedPublications} />

        <Group
          id="inbox-title"
          title="Inbox"
          count={unread > 0 ? `${unread} unread` : 'nothing unread'}
          href="/app/inbox"
          hrefLabel="Open inbox"
        >
          {recent.length > 0 ? (
            <ul className="td-list">
              {recent.map((item) => (
                <li key={item.id} className="td-row">
                  <span className="td-dot" data-tone={item.read ? 'muted' : 'accent'} aria-hidden="true" />
                  <div className="td-row-main">
                    <p className={item.read ? 'm-0 text-[14px] text-[var(--text-secondary)]' : 'td-row-title'}>
                      {item.read ? null : <span className="sr-only">Unread: </span>}
                      {item.title}
                    </p>
                    {item.body ? <p className="td-row-sub">{item.body}</p> : null}
                  </div>
                  <div className="td-row-meta">
                    <span>{formatDate(item.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Nothing in your inbox." body="Notifications about your projects arrive here." />
          )}
        </Group>

        <Group
          id="runners-title"
          title="Saved runner records"
          count={runners.length}
          href="/app/runners"
          hrefLabel="View runner records"
        >
          {runners.length > 0 ? (
            <ul className="td-list">
              {runners.map((runner) => (
                <li key={runner.id} className="td-row">
                  <Icon name="runner" className="shrink-0 text-[var(--text-muted)]" />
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
            <Empty
              title="Personal connector is upcoming."
              body="Use a task’s saved Markdown brief with your own agent."
              actions={
                <Link href="/guide/work-with-your-agent" className="td-btn td-btn-sm">
                  Work with your agent
                </Link>
              }
            />
          )}
        </Group>
      </main>
    </AppFrame>
  );
}
