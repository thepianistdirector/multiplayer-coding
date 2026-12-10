import { NavLink } from './NavLink';
import { isPublicProject, visibilityLabel } from './labels';

export type ProjectNavProject = { slug: string; name: string; visibility: string };

/**
 * The sections of a project, the same on its public and its work pages. Story, images and
 * details are edited from Settings. Someone without the Settings tab can still reach those
 * pages by link, and they count as the overview.
 */
function sections(slug: string, canManage: boolean): { label: string; href: string; exact: boolean; also: string[] }[] {
  const overview = `/projects/${slug}`;
  const work = `/p/${slug}`;
  const settings = `${overview}/settings`;
  const editing = ['story', 'images', 'details'].map((path) => `${work}/${path}`);
  return [
    { label: 'Overview', href: overview, exact: true, also: canManage ? [] : [settings, ...editing] },
    { label: 'Roadmap', href: `${overview}/roadmap`, exact: false, also: [] },
    { label: 'Quests', href: `${overview}/quests`, exact: false, also: [`${overview}/tasks`, `${work}/tasks`] },
    { label: 'Members', href: `${work}/members`, exact: false, also: [] },
    ...(canManage ? [{ label: 'Settings', href: settings, exact: true, also: editing }] : []),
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
