import Link from 'next/link';
import { Avatar } from './Avatar';
import { SidebarHeader, type Viewer } from './Frame';
import { Icon, type IconName } from './Icon';
import { NavLink } from './NavLink';
import { ProjectDisclosure } from './ProjectDisclosure';
import { isPublicProject, kindLabel, plural, roleLabel, roleRank, visibilityLabel } from './labels';

export type ProjectNavProject = { slug: string; name: string; visibility: string; kind: string };
/** `unreadCount` is the viewer's personal count from the batched backend list; absent or zero shows nothing. */
export type ChannelEntry = { id: string; name: string; unreadCount?: number };
export type MemberEntry = { userId: string; displayName: string; role: string; sponsored: boolean };
export type SwitcherEntry = { slug: string; name: string; visibility: string };

/**
 * `exact` is always stated: true for the Overview hub (its children have their own
 * entries), false for sections that should stay current on their nested routes.
 * A required boolean keeps `exact={item.exact}` valid under exactOptionalPropertyTypes.
 * `also` lists routes without an entry of their own that the section stays current on.
 */
export type Section = { label: string; href: string; exact: boolean; icon: IconName; also: readonly string[] };
export type NavGroup = { label: string | null; items: Section[] };

/** Caption of the secondary group; the same word in the sidebar and the small-screen strip. */
export const PROJECT_GROUP_LABEL = 'Project';

/**
 * Workspace sections by job. The first group is primary and uncaptioned: orient
 * (Overview), decide (Proposals), contribute (Tasks). The second group holds the
 * records about the project that are consulted rather than worked in; it renders
 * as a disclosure. Builds, Treasury, Story and Images are reached from the
 * Overview instead of everyday navigation, so Overview stays current on them.
 * Every href is an existing route.
 */
export function projectGroups(slug: string): NavGroup[] {
  const overviewChildren = ['builds', 'treasury', 'story', 'images'].map((path) => `/p/${slug}/${path}`);
  return [
    {
      label: null,
      items: [
        { label: 'Overview', href: `/p/${slug}`, exact: true, icon: 'circle-dot', also: overviewChildren },
        // Proposals are drafted and compared, not only balloted: the compose glyph reads
        // better at 16px than the ballot box, which looked like an hourglass. The shared
        // vote glyph stays on real ballot surfaces only.
        { label: 'Proposals', href: `/p/${slug}/proposals`, exact: false, icon: 'compose', also: [] },
        { label: 'Quests', href: `/p/${slug}/tasks`, exact: false, icon: 'check', also: [] },
      ],
    },
    {
      label: PROJECT_GROUP_LABEL,
      items: [
        { label: 'Needs', href: `/p/${slug}/needs`, exact: false, icon: 'sparkle', also: [] },
        { label: 'Members', href: `/p/${slug}/members`, exact: false, icon: 'users', also: [] },
        { label: 'Pulls', href: `/p/${slug}/pulls`, exact: false, icon: 'pull', also: [] },
        { label: 'Releases', href: `/p/${slug}/releases`, exact: false, icon: 'tag', also: [] },
      ],
    },
  ];
}

export function projectSections(slug: string): Section[] {
  return projectGroups(slug).flatMap((group) => group.items);
}

/** The primary three, for callers that show only everyday sections. */
export function primaryProjectSections(slug: string): Section[] {
  return projectGroups(slug)[0]?.items ?? [];
}

/** The secondary records group. */
export function projectRecordSections(slug: string): Section[] {
  return projectGroups(slug)[1]?.items ?? [];
}

function SectionRows({ items }: { items: Section[] }) {
  return (
    <>
      {items.map((item) => (
        <NavLink key={item.href} href={item.href} exact={item.exact} also={item.also} className="td-nav-link">
          <Icon name={item.icon} />
          <span className="td-nav-label">{item.label}</span>
        </NavLink>
      ))}
    </>
  );
}

/**
 * The sections as the sidebar and the small-screen menu show them: the primary
 * three as plain rows, then the records group inside a native disclosure that is
 * open whenever the current route is inside it.
 */
function SectionLinks({ slug }: { slug: string }) {
  const records = projectRecordSections(slug);
  return (
    <>
      <nav aria-label="Project sections" className="td-nav td-nav-sub">
        <SectionRows items={primaryProjectSections(slug)} />
      </nav>
      <ProjectDisclosure label={PROJECT_GROUP_LABEL} items={records} mode="inline">
        <nav aria-label={PROJECT_GROUP_LABEL} className="td-nav td-nav-sub">
          <SectionRows items={records} />
        </nav>
      </ProjectDisclosure>
    </>
  );
}

function ChannelLinks({ slug, channels }: { slug: string; channels: ChannelEntry[] }) {
  return (
    <>
      {channels.map((channel) => (
        <NavLink key={channel.id} href={`/p/${slug}/channels/${channel.id}`} className="td-nav-link">
          <Icon name="hash" />
          <span className="td-nav-label">{channel.name}</span>
          {channel.unreadCount !== undefined && channel.unreadCount > 0 ? (
            <span className="td-history-nav-count">
              <span aria-hidden="true">{channel.unreadCount}</span>
              <span className="sr-only">{plural(channel.unreadCount, 'unread message')}</span>
            </span>
          ) : null}
        </NavLink>
      ))}
    </>
  );
}

/** The project's identity at the head of its section list: name, visibility and kind, and its public page. */
function ProjectHead({ project }: { project: ProjectNavProject }) {
  const isPublic = isPublicProject(project);
  return (
    <div className="td-side-project">
      <p className="td-side-project-name">
        <Icon name="box" size={14} />
        <span>{project.name}</span>
      </p>
      <p className="td-side-project-meta">
        {visibilityLabel(project.visibility)} · {kindLabel(project.kind)} ·{' '}
        <Link href={`/projects/${project.slug}`}>{isPublic ? 'Public page' : 'About'}</Link>
      </p>
    </div>
  );
}

/** Help links at the foot of the sidebar; the guide is authored separately. */
function HelpLinks() {
  return (
    <div className="td-nav-group td-nav-foot">
      <p className="td-nav-caption">
        <span>Help</span>
      </p>
      <nav aria-label="Help" className="td-nav td-nav-sub">
        <NavLink href="/guide" className="td-nav-link">
          <Icon name="info" />
          <span className="td-nav-label">Getting started</span>
        </NavLink>
      </nav>
    </div>
  );
}

/**
 * Workspace sidebar for a project: brand row and account items, the project's
 * identity, its three primary sections and the records disclosure, its channels,
 * the other projects the viewer can open (closed until needed), and help.
 * Compact 28px rows, 13px type, one icon per row. No icon-only controls: Explore
 * is a row below the brand, and creation lives beside the list it creates into.
 */
export function ProjectSidebar({
  project,
  channels,
  switcher,
  viewer = null,
  yourProjects,
}: {
  project: ProjectNavProject;
  channels: ChannelEntry[];
  switcher: SwitcherEntry[];
  viewer?: Viewer;
  yourProjects?: SwitcherEntry[] | undefined;
}) {
  const own = viewer !== null && yourProjects !== undefined && yourProjects.length > 0;
  const source = own && yourProjects ? yourProjects : switcher;
  const others = source.filter((item) => item.slug !== project.slug);
  return (
    <>
      <SidebarHeader viewer={viewer} explore={false} />
      <nav aria-label="Account" className="td-nav">
        {viewer ? (
          <>
            <NavLink href="/app" exact className="td-nav-link">
              <Icon name="home" />
              <span className="td-nav-label">Home</span>
            </NavLink>
            <NavLink href="/app/inbox" className="td-nav-link">
              <Icon name="inbox" />
              <span className="td-nav-label">Inbox</span>
            </NavLink>
            <NavLink href="/app/quests" className="td-nav-link">
              <Icon name="flag" />
              <span className="td-nav-label">My quests</span>
            </NavLink>
          </>
        ) : null}
        <NavLink href="/explore" className="td-nav-link">
          <Icon name="compass" />
          <span className="td-nav-label">Explore</span>
        </NavLink>
      </nav>
      <div className="td-nav-group">
        <ProjectHead project={project} />
        <SectionLinks slug={project.slug} />
      </div>
      <div className="td-nav-group">
        <p className="td-nav-caption">
          <span>Channels</span>
        </p>
        {channels.length === 0 ? (
          <p className="td-nav-empty">No channels yet.</p>
        ) : (
          <nav aria-label="Channels" className="td-nav td-nav-sub">
            <ChannelLinks slug={project.slug} channels={channels} />
          </nav>
        )}
      </div>
      {viewer === null ? null : (
        <details className="td-nav-details td-nav-group">
          <summary className="td-nav-caption td-nav-summary">
            <span>{own ? 'Your projects' : 'Projects'}</span>
            <Icon name="chevron-down" size={12} />
          </summary>
          {others.length === 0 ? (
            <p className="td-nav-empty">No other projects visible to you.</p>
          ) : (
            <nav aria-label={own ? 'Your other projects' : 'Other projects'} className="td-nav td-nav-sub">
              {others.map((item) => (
                <Link key={item.slug} href={`/p/${item.slug}`} className="td-nav-link">
                  <Icon name="box" />
                  <span className="td-nav-label">{item.name}</span>
                  {item.visibility !== 'PUBLIC' ? (
                    <span className="td-nav-note">{visibilityLabel(item.visibility)}</span>
                  ) : null}
                </Link>
              ))}
            </nav>
          )}
        </details>
      )}
      <HelpLinks />
    </>
  );
}

/** Sections and channels only, for callers composing their own menu. */
export function ProjectMenuLinks({ project, channels }: { project: ProjectNavProject; channels: ChannelEntry[] }) {
  return (
    <>
      <div className="td-nav-group">
        <ProjectHead project={project} />
        <SectionLinks slug={project.slug} />
      </div>
      {channels.length > 0 ? (
        <div className="td-nav-group">
          <p className="td-nav-caption">
            <span>Channels</span>
          </p>
          <nav aria-label="Channels" className="td-nav td-nav-sub">
            <ChannelLinks slug={project.slug} channels={channels} />
          </nav>
        </div>
      ) : null}
    </>
  );
}

/**
 * Small-screen strip under the top bar: the same three primary sections as the
 * sidebar, then the records group as a drop-down whose summary names the current
 * section when the route is inside it. Channels stay in the menu. Four items fit
 * at 320px without scrolling; if a label ever does not fit, the strip wraps
 * rather than clipping.
 */
export function ProjectTabs({ slug }: { slug: string }) {
  const records = projectRecordSections(slug);
  return (
    <nav aria-label="Project sections" className="td-subnav">
      <div className="td-seg">
        {primaryProjectSections(slug).map((item) => (
          <NavLink key={item.href} href={item.href} exact={item.exact} also={item.also} className="td-seg-item">
            {item.label}
          </NavLink>
        ))}
        <ProjectDisclosure label={PROJECT_GROUP_LABEL} items={records} mode="menu">
          <nav aria-label={PROJECT_GROUP_LABEL} className="td-nav">
            <SectionRows items={records} />
          </nav>
        </ProjectDisclosure>
      </div>
    </nav>
  );
}

/** Who is on the project, maintainers first. Available to pages that list people beside their content. */
export function ProjectPeople({ slug, members, presorted = false }: { slug: string; members: MemberEntry[]; presorted?: boolean }) {
  const sorted = presorted ? members : [...members].sort(
    (a, b) => roleRank(a.role) - roleRank(b.role) || a.displayName.localeCompare(b.displayName),
  );
  const shown = sorted.slice(0, 8);
  const remaining = sorted.length - shown.length;
  return (
    <section aria-labelledby="people-context-title" className="td-group">
      <div className="td-group-head">
        <h2 id="people-context-title">People</h2>
        <span className="td-group-count">{members.length}</span>
        <Link href={`/p/${slug}/members`}>All members</Link>
      </div>
      {shown.length === 0 ? (
        <p className="td-more">No members yet.</p>
      ) : (
        <ul className="td-list">
          {shown.map((member) => (
            <li key={member.userId} className="td-row !min-h-[36px]">
              <Avatar name={member.displayName} />
              <div className="td-row-main">
                <span className="td-row-title !text-[13px]">{member.displayName}</span>
              </div>
              <div className="td-row-meta">
                <span>{roleLabel(member.role)}</span>
                {member.sponsored ? <span>· sponsored</span> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {remaining > 0 ? <p className="td-more">and {remaining} more</p> : null}
    </section>
  );
}
