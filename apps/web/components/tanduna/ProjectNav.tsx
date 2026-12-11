import { NavLink } from './NavLink';
import { isPublicProject, visibilityLabel } from './labels';

export type ProjectNavProject = { slug: string; name: string; visibility: string };

/**
 * The sections of a project, the same on its public and its work pages. Story, images and
 * details are edited under Settings. Someone without the Settings tab can still reach those
 * pages by link, and they count as the project page.
 */
function sections(slug: string, canManage: boolean): { label: string; href: string; exact: boolean; also: string[] }[] {
  const overview = `/projects/${slug}`;
  const settings = `${overview}/settings`;
  const editing = ['story', 'images', 'details'].map((page) => `${settings}/${page}`);
  return [
    { label: 'Roadmap', href: overview, exact: true, also: canManage ? [] : [settings, ...editing] },
    { label: 'Quests', href: `${overview}/quests`, exact: false, also: [] },
    { label: 'Members', href: `${overview}/members`, exact: false, also: [] },
    ...(canManage ? [
      { label: 'Review', href: `${overview}/review`, exact: true, also: [] },
      { label: 'Settings', href: settings, exact: false, also: [] },
    ] : []),
  ];
}

/** Under the top bar on a project's pages: which project this is and its sections. */
export function ProjectBar({ project, canManage = false }: { project: ProjectNavProject; canManage?: boolean }) {
  return (
    <section className="td-projectbar" aria-label="Project">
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
    </section>
  );
}
