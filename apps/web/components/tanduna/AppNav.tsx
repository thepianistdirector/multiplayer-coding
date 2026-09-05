import { SidebarHeader, type Viewer } from './Frame';
import { Icon } from './Icon';
import { NavLink } from './NavLink';
import { visibilityLabel } from './labels';

export type NavProject = { slug: string; name: string; visibility: string };

/**
 * Signed-in sidebar: account hubs, the viewer's projects, creation entry points
 * and help. Rendered in the desktop sidebar and inside the small-screen menu, so it
 * uses aria-labels rather than ids to avoid duplicate identifiers in one document.
 */
export function AppNavLinks({
  projects,
  isJamHost = false,
  viewer = null,
}: {
  projects: NavProject[];
  isJamHost?: boolean;
  viewer?: Viewer;
}) {
  return (
    <>
      <SidebarHeader viewer={viewer} create={{ href: '/app/projects/new', label: 'New project' }} />
      <nav aria-label="Account" className="td-nav">
        <NavLink href="/app" exact className="td-nav-link">
          <Icon name="home" />
          <span className="td-nav-label">Home</span>
        </NavLink>
        <NavLink href="/app/inbox" className="td-nav-link">
          <Icon name="inbox" />
          <span className="td-nav-label">Inbox</span>
        </NavLink>
        <NavLink href="/app/runners" className="td-nav-link">
          <Icon name="runner" />
          <span className="td-nav-label">Runners</span>
        </NavLink>
        <NavLink href="/explore" className="td-nav-link">
          <Icon name="compass" />
          <span className="td-nav-label">Explore</span>
        </NavLink>
        <NavLink href="/jams" className="td-nav-link">
          <Icon name="flag" />
          <span className="td-nav-label">Jams</span>
        </NavLink>
      </nav>
      <div className="td-nav-group">
        <p className="td-nav-caption">
          <span>Your projects</span>
        </p>
        {projects.length === 0 ? (
          <p className="td-nav-empty">None yet.</p>
        ) : (
          <nav aria-label="Your projects" className="td-nav td-nav-sub">
            {projects.map((project) => (
              <NavLink key={project.slug} href={`/p/${project.slug}`} className="td-nav-link">
                <Icon name="box" />
                <span className="td-nav-label">{project.name}</span>
                {project.visibility !== 'PUBLIC' ? (
                  <span className="td-nav-note">{visibilityLabel(project.visibility)}</span>
                ) : null}
              </NavLink>
            ))}
          </nav>
        )}
      </div>
      <div className="td-nav-group">
        <p className="td-nav-caption">
          <span>Create</span>
        </p>
        <nav aria-label="Create" className="td-nav td-nav-sub">
          <NavLink href="/app/projects/new" className="td-nav-link">
            <Icon name="plus" />
            <span className="td-nav-label">New project</span>
          </NavLink>
          <NavLink href="/app/organizations/new" className="td-nav-link">
            <Icon name="users" />
            <span className="td-nav-label">New organization</span>
          </NavLink>
          {isJamHost ? (
            <NavLink href="/app/jams/new" className="td-nav-link">
              <Icon name="flag" />
              <span className="td-nav-label">New build jam</span>
            </NavLink>
          ) : null}
        </nav>
      </div>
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
    </>
  );
}
