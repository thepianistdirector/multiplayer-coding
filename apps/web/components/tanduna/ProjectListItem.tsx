import Link from 'next/link';
import { Icon } from './Icon';
import { Tag } from './Tag';
import { isPublicProject, kindLabel, visibilityLabel } from './labels';
import { categoryLabel } from '../../lib/quest-board';

export type ProjectListEntry = {
  slug: string;
  name: string;
  tagline: string;
  visibility: string;
  kind: string;
  category?: string;
};

/**
 * One project row. The name is the link; the right side states two separate
 * facts, the kind and the visibility. Nothing here infers a license or a plan
 * from those facts.
 */
export function ProjectListItem({
  project,
  href,
  showCategory = true,
}: {
  project: ProjectListEntry;
  href?: string;
  showCategory?: boolean;
}) {
  const target = href ?? `/projects/${project.slug}`;
  return (
    <li className="td-row">
      <Icon name="box" className="shrink-0 text-[var(--text-muted)]" />
      <div className="td-row-main">
        <Link href={target} className="td-row-title">
          {project.name}
        </Link>
        {project.tagline ? <p className="td-row-sub">{project.tagline}</p> : null}
      </div>
      <div className="td-row-meta">
        {showCategory && project.category ? <span>{categoryLabel(project.category)}</span> : null}
        <Tag dot={false}>{kindLabel(project.kind)}</Tag>
        <Tag tone={isPublicProject(project) ? 'success' : 'muted'}>{visibilityLabel(project.visibility)}</Tag>
      </div>
    </li>
  );
}
