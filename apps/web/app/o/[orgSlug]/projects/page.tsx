import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { Icon } from '../../../../components/tanduna/Icon';
import { ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { OrganizationNav } from '../../../../components/tanduna/OrganizationNav';
import { ProjectListItem } from '../../../../components/tanduna/ProjectListItem';
import { loadOrgWorkspace } from '../../../../lib/load-org';
import { isOrganizationMember, organizationProjectNewPath } from '../../../../lib/organization-project-form';

export default async function OrgProjects({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { org, projects, members, user } = await loadOrgWorkspace(orgSlug);
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  // Any actual member, in any role, may start a project here; the New route checks again.
  const member = isOrganizationMember(members, user?.id ?? null);

  return (
    <SiteFrame viewer={viewer}>
      <main className="td-page">
        <nav aria-label="Breadcrumb">
          <ol className="td-crumbs -ml-1.5">
            <li>
              <Link href={`/o/${org.slug}`}>{org.name}</Link>
            </li>
            <li>
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <span aria-current="page">Projects</span>
            </li>
          </ol>
        </nav>

        <div className="mt-4">
          <ContentTitle
            title="Projects"
            count={projects.length}
            sub={`Projects from ${org.name} that you can open. Organization access still follows each project's visibility.`}
            actions={
              member ? (
                <Link href={organizationProjectNewPath(org.slug)} className="td-btn td-btn-primary td-btn-sm">
                  New
                </Link>
              ) : undefined
            }
          />
        </div>
        <OrganizationNav
          slug={org.slug}
          active="projects"
          projectCount={projects.length}
          memberCount={members.length}
        />

        <Group id="all-organization-projects-title" title="All projects" count={projects.length}>
          {projects.length > 0 ? (
            <ul className="td-list">
              {projects.map((project) => (
                <ProjectListItem key={project.id} project={project} href={`/p/${project.slug}`} />
              ))}
            </ul>
          ) : (
            <Empty
              title="No organization projects are visible to you."
              body="A project will appear here when this organization has one you can open."
            />
          )}
        </Group>
      </main>
    </SiteFrame>
  );
}
