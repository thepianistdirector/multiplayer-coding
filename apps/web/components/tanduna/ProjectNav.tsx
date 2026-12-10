import Link from 'next/link';
import { Avatar } from './Avatar';
import { NavLink } from './NavLink';
import { isPublicProject, roleLabel, roleRank, visibilityLabel } from './labels';

export type ProjectNavProject = { slug: string; name: string; visibility: string };
export type MemberEntry = { userId: string; displayName: string; role: string; sponsored: boolean };

/**
 * The sections of a project, the same on its public and its work pages. Story, images and
 * details are edited from Settings. A member without settings can still reach them and the
 * work home from older links, and those count as their overview.
 */
function sections(slug: string, canManage: boolean): { label: string; href: string; exact: boolean; also: string[] }[] {
  const overview = `/projects/${slug}`;
  const work = `/p/${slug}`;
  const editing = ['story', 'images', 'details'].map((path) => `${work}/${path}`);
  return [
    { label: 'Overview', href: overview, exact: true, also: canManage ? [] : [work, ...editing] },
    { label: 'Roadmap', href: `${overview}/roadmap`, exact: false, also: [] },
    { label: 'Quests', href: `${work}/tasks`, exact: false, also: [`${overview}/tasks`] },
    { label: 'Members', href: `${work}/members`, exact: false, also: [] },
    ...(canManage ? [{ label: 'Settings', href: work, exact: true, also: editing }] : []),
  ];
}

/** Under the top bar on a project's pages: which project this is and its sections. */
export function ProjectBar({ project, canManage = false }: { project: ProjectNavProject; canManage?: boolean }) {
  return (
    <div className="td-projectbar">
      <div className="td-wrap td-projectbar-inner">
        <p className="td-projectbar-name">
          <span>{project.name}</span>
          {isPublicProject(project) ? null : <span className="td-tag">{visibilityLabel(project.visibility)}</span>}
        </p>
        <nav aria-label="Project sections" className="td-seg td-projectbar-tabs">
          {sections(project.slug, canManage).map((item) => (
            <NavLink key={item.href} href={item.href} exact={item.exact} also={item.also} className="td-seg-item">
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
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
