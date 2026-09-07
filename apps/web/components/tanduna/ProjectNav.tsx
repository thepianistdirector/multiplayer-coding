import Link from 'next/link';
import { Avatar } from './Avatar';
import { SidebarHeader, type Viewer } from './Frame';
import { Icon, type IconName } from './Icon';
import { NavLink } from './NavLink';
import { isPublicProject, kindLabel, roleLabel, roleRank, visibilityLabel } from './labels';

export type ProjectNavProject = { slug: string; name: string; visibility: string; kind: string };
export type ChannelEntry = { id: string; name: string };
export type MemberEntry = { userId: string; displayName: string; role: string; sponsored: boolean };
export type SwitcherEntry = { slug: string; name: string; visibility: string };

/**
 * `exact` is always stated: true for the Overview hub (its children have their own
 * entries), false for sections that should stay current on their nested routes.
 * A required boolean keeps `exact={item.exact}` valid under exactOptionalPropertyTypes.
 */
export type Section = { label: string; href: string; exact: boolean; icon: IconName };
export type NavGroup = { label: string | null; items: Section[] };

/**
 * Workspace sections, grouped by what a person is doing: steering, building,
 * or looking after the project. Every href is an existing route.
 */
export function projectGroups(slug: string): NavGroup[] {
  return [
    { label: null, items: [{ label: 'Overview', href: `/p/${slug}`, exact: true, icon: 'circle-dot' }] },
    // Proposals are drafted and compared, not only balloted: the existing compose glyph
    // reads better at 16px than the ballot box, which looked like an hourglass. The shared
    // vote glyph is unchanged on real ballot surfaces.
    { label: 'Steer', items: [{ label: 'Proposals', href: `/p/${slug}/proposals`, exact: false, icon: 'compose' }] },
    {
      label: 'Build',
      items: [
        { label: 'Tasks', href: `/p/${slug}/tasks`, exact: false, icon: 'check' },
        { label: 'Builds', href: `/p/${slug}/builds`, exact: false, icon: 'bolt' },
        { label: 'Pulls', href: `/p/${slug}/pulls`, exact: false, icon: 'pull' },
        { label: 'Releases', href: `/p/${slug}/releases`, exact: false, icon: 'tag' },
      ],
    },
    {
      label: 'Project',
      items: [
        { label: 'Members', href: `/p/${slug}/members`, exact: false, icon: 'users' },
        { label: 'Treasury', href: `/p/${slug}/treasury`, exact: false, icon: 'coins' },
      ],
    },
  ];
}

export function projectSections(slug: string): Section[] {
  return projectGroups(slug).flatMap((group) => group.items);
}

/** The sections with their group captions, as the sidebar and the small-screen menu show them. */
function SectionLinks({ slug }: { slug: string }) {
  return (
    <>
      {projectGroups(slug).map((group, index) => (
        <div key={group.label ?? index} className="td-nav">
          {group.label ? <p className="td-nav-caption td-nav-caption-sub">{group.label}</p> : null}
          {group.items.map((item) => (
            <NavLink key={item.href} href={item.href} exact={item.exact} className="td-nav-link">
              <Icon name={item.icon} />
              <span className="td-nav-label">{item.label}</span>
            </NavLink>
          ))}
        </div>
      ))}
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
 * Workspace sidebar for a project: brand row, account items, the project's
 * identity and grouped sections, its channels, the other projects the viewer can
 * open, and help. Compact 28px rows, 13px type, one icon per row.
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
      <SidebarHeader
        viewer={viewer}
        create={viewer ? { href: `/p/${project.slug}/proposals/new`, label: 'New proposal' } : undefined}
      />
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
          </>
        ) : null}
        <NavLink href="/explore" className="td-nav-link">
          <Icon name="compass" />
          <span className="td-nav-label">Explore</span>
        </NavLink>
      </nav>
      <div className="td-nav-group">
        <ProjectHead project={project} />
        <nav aria-label="Project sections" className="td-nav td-nav-sub">
          <SectionLinks slug={project.slug} />
        </nav>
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
      {viewer === null ? null : <div className="td-nav-group">
        <p className="td-nav-caption">
          <span>{own ? 'Your projects' : 'Projects'}</span>
        </p>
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
      </div>}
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
        <nav aria-label="Project menu" className="td-nav td-nav-sub">
          <SectionLinks slug={project.slug} />
        </nav>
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
 * Horizontal, scrollable section strip for small screens. The workspace layout
 * renders it under the top strip so the current section is visible and the next
 * one is one tap away without opening the menu.
 */
export function ProjectTabs({ slug }: { slug: string }) {
  return (
    <nav aria-label="Project sections" className="td-subnav">
      <div className="td-seg">
        {projectSections(slug).map((item) => (
          <NavLink key={item.href} href={item.href} exact={item.exact} className="td-seg-item">
            {item.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

/** Who is on the project, maintainers first. Used in the overview's properties column. */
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
