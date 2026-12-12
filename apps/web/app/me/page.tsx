import Link from 'next/link';
import type { Metadata } from 'next';
import { Empty } from '../../components/tanduna/Empty';
import { AppFrame, SiteFrame } from '../../components/tanduna/Frame';
import { ContentTitle, Group } from '../../components/tanduna/LocationBar';
import { Avatar } from '../../components/tanduna/Avatar';
import { Icon } from '../../components/tanduna/Icon';
import { MyQuestList } from '../../components/tanduna/MyQuestList';
import { NotificationTitle } from '../../components/tanduna/NotificationTitle';
import { ProjectListItem } from '../../components/tanduna/ProjectListItem';
import { formatDate, isPublicProject, plural } from '../../components/tanduna/labels';
import { currentActor } from '../../lib/actor';
import { navigationViewer, pendingReviews } from '../../lib/navigation-viewer';
import { getApp } from '../../lib/app-instance';
import { classifyTargetUrl } from '../../lib/inbox-triage';
import { loadMyQuests } from '../../lib/my-quests';
import { listActorProjects } from '../../lib/scoped';

export const metadata: Metadata = { title: 'Home · Tanduna' };

/** Where you land when signed in: the quests you hold, what happened since, and your projects. */
export default async function AppHome() {
  const user = await currentActor();
  if (!user) {
    return (
      <SiteFrame viewer={null}>
        <main className="td-page">
          <div className="max-w-lg">
            <h1 className="td-title !text-[24px] !leading-[30px]">Sign in to see your quests</h1>
            <p className="td-sub">
              The quests you claim, your notifications and your projects are here. Public projects can be read without an
              account.
            </p>
            <div className="td-form-actions mt-5">
              <Link href="/auth/sign-in" className="td-btn td-btn-primary">
                Sign in
              </Link>
              <Link href="/quests" className="td-btn">
                Browse quests
              </Link>
            </div>
          </div>
        </main>
      </SiteFrame>
    );
  }

  const app = await getApp();
  const [quests, projects, inbox, reviews] = await Promise.all([
    loadMyQuests(app, user.id),
    listActorProjects(app, user.id),
    app.inbox(user.id),
    // The main Review link stays available even when its optional count cannot be read.
    pendingReviews(user.id),
  ]);
  const isOpen = (status: string) => status !== 'DONE' && status !== 'CANCELLED';
  const open = quests.filter((quest) => isOpen(quest.status));
  const closed = quests.filter((quest) => !isOpen(quest.status));
  const activeInbox = inbox.filter((item) => item.archivedAt == null);
  const unread = activeInbox.filter((item) => !item.read).length;
  const recent = [...activeInbox].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
  // Public projects first; each row says whether it is public, unlisted or private.
  const myProjects = [...projects].sort((a, b) => Number(isPublicProject(b)) - Number(isPublicProject(a)));
  const viewer = await navigationViewer(user, reviews);

  return (
    <AppFrame viewer={viewer}>
      <main className="td-content td-home">
        <ContentTitle
          title="Home"
          sub={open.length ? `${open.length} active ${open.length === 1 ? 'claim' : 'claims'}` : 'Find a quest or start a project.'}
          actions={
            <>
              {reviews !== null && reviews > 0 ? (
                <Link href="/review" className="td-btn td-btn-primary">
                  <Icon name="pull" />
                  {`Review ${plural(reviews, 'pull request')}`}
                </Link>
              ) : null}
              <Link href={`/u/${viewer.username}`} className="td-btn td-btn-ghost">
                <Avatar name={viewer.displayName} /> My Record
              </Link>
              <Link href="/me/settings" className="td-btn">Profile settings</Link>
            </>
          }
        />
        <div className="td-home-grid">
          <Group
            id="quests-title"
            title="Your quests"
            count={open.length}
            {...(open.length > 0 ? { href: '/quests', hrefLabel: 'Browse quests' } : {})}
          >
            {open.length > 0 ? (
              <MyQuestList rows={open} />
            ) : (
              <Empty
                align="start"
                title="You hold no open quest."
                body="Pick one from the board and claim it on its page."
                actions={
                  <Link href="/quests" className="td-btn td-btn-sm td-btn-primary">
                    Browse quests
                  </Link>
                }
              />
            )}
            {closed.length > 0 ? (
              <details className="td-details mt-3">
                <summary>Done or cancelled ({closed.length})</summary>
                <div className="td-details-body">
                  <MyQuestList rows={closed} />
                </div>
              </details>
            ) : null}
          </Group>

          <Group
            id="inbox-title"
            title="Inbox"
            count={unread > 0 ? `${unread} unread` : 'nothing unread'}
            href="/me/inbox"
            hrefLabel="Open inbox"
          >
            {recent.length > 0 ? (
              <ul className="td-list">
                {recent.map((item, index) => (
                  <li key={item.id} className="td-row">
                    <span className="td-dot" data-tone={item.read ? 'muted' : 'accent'} aria-hidden="true" />
                    <div className="td-row-main">
                      <p className={item.read ? 'm-0 text-[14px] text-[var(--text-secondary)]' : 'td-row-title'}>
                        {item.read ? null : <span className="sr-only">Unread: </span>}
                        <NotificationTitle
                          title={item.title}
                          target={classifyTargetUrl(item.targetUrl)}
                          className="td-link [&>svg]:ml-1 [&>svg]:inline"
                          descriptionId={item.body ? `home-notice-${index}` : undefined}
                        />
                      </p>
                      {item.body ? <p className="td-row-sub" id={`home-notice-${index}`}>{item.body}</p> : null}
                    </div>
                    <div className="td-row-meta">
                      <span>{formatDate(item.createdAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty align="start" title="Nothing in your inbox." />
            )}
          </Group>

          <Group
            id="projects-title"
            title="Your projects"
            count={myProjects.length}
            {...(myProjects.length > 0 ? { href: '/new', hrefLabel: 'New project' } : {})}
          >
            {myProjects.length > 0 ? (
              <ul className="td-list">
                {myProjects.map((project) => (
                  <ProjectListItem key={project.id} project={project} />
                ))}
              </ul>
            ) : (
              <Empty
                align="start"
                title="You are not in a project yet."
                actions={
                  <>
                    <Link href="/projects" className="td-btn td-btn-sm">
                      Explore projects
                    </Link>
                    <Link href="/new" className="td-btn td-btn-sm">
                      New project
                    </Link>
                  </>
                }
              />
            )}
          </Group>
        </div>
      </main>
    </AppFrame>
  );
}
