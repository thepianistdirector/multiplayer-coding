import Link from 'next/link';
import { Avatar } from './Avatar';
import { NavLink } from './NavLink';
import { isPublicProject, roleLabel, roleRank, visibilityLabel } from './labels';

export type ProjectNavProject = { slug: string; name: string; visibility: string };
export type MemberEntry = { userId: string; displayName: string; role: string; sponsored: boolean };

/** Story and Images are reached from the Overview, so Overview stays current on them. */
function sections(slug: string): { label: string; href: string; exact: boolean; also: string[] }[] {
  return [
    { label: 'Overview', href: `/p/${slug}`, exact: true, also: ['story', 'images'].map((path) => `/p/${slug}/${path}`) },
    { label: 'Quests', href: `/p/${slug}/tasks`, exact: false, also: [] },
    { label: 'Members', href: `/p/${slug}/members`, exact: false, also: [] },
  ];
}

/** Under the top bar on a project's work pages: which project this is and its sections. */
export function ProjectBar({ project }: { project: ProjectNavProject }) {
  const isPublic = isPublicProject(project);
  return (
    <div className="td-projectbar">
      <div className="td-wrap td-projectbar-inner">
        <p className="td-projectbar-name">
          <span>{project.name}</span>
          {isPublic ? null : <span className="td-tag">{visibilityLabel(project.visibility)}</span>}
        </p>
        <nav aria-label="Project sections" className="td-seg">
          {sections(project.slug).map((item) => (
            <NavLink key={item.href} href={item.href} exact={item.exact} also={item.also} className="td-seg-item">
              {item.label}
            </NavLink>
          ))}
        </nav>
        <Link href={`/projects/${project.slug}`} className="td-projectbar-link">
          {isPublic ? 'Public page' : 'About'}
        </Link>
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
