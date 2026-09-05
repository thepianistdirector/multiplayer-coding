import { Seg } from './LocationBar';

export type OrganizationSection = 'overview' | 'projects' | 'members';

/** Compact organization navigation with one unambiguous current section. */
export function OrganizationNav({
  slug,
  active,
  projectCount,
  memberCount,
}: {
  slug: string;
  active: OrganizationSection;
  projectCount: number;
  memberCount: number;
}) {
  return (
    <div className="mt-6 overflow-x-auto pb-1">
      <Seg
        label="Organization sections"
        items={[
          { label: 'Overview', href: `/o/${slug}`, current: active === 'overview' },
          { label: 'Projects', href: `/o/${slug}/projects`, current: active === 'projects', count: projectCount },
          { label: 'Members', href: `/o/${slug}/members`, current: active === 'members', count: memberCount },
        ]}
      />
    </div>
  );
}
