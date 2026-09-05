import Link from 'next/link';
import { Empty } from '../../../components/tanduna/Empty';
import { SiteFrame } from '../../../components/tanduna/Frame';
import { Icon } from '../../../components/tanduna/Icon';
import { ContentTitle, Group } from '../../../components/tanduna/LocationBar';
import { OrganizationMemberList, sortOrganizationMembers } from '../../../components/tanduna/OrganizationMemberList';
import { OrganizationNav } from '../../../components/tanduna/OrganizationNav';
import { ProjectListItem } from '../../../components/tanduna/ProjectListItem';
import { Tag } from '../../../components/tanduna/Tag';
import { plural } from '../../../components/tanduna/labels';
import { loadOrgWorkspace } from '../../../lib/load-org';

export default async function OrgOverview({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { org, projects, members, user } = await loadOrgWorkspace(orgSlug);
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;
  const sortedMembers = sortOrganizationMembers(members);

  return (
    <SiteFrame viewer={viewer}>
      <main className="td-page">
        <nav aria-label="Breadcrumb">
          <ol className="td-crumbs -ml-1.5">
            <li>
              <Link href="/explore">Explore</Link>
            </li>
            <li>
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <span aria-current="page">{org.name}</span>
            </li>
          </ol>
        </nav>

        <div className="mt-4">
          <ContentTitle
            title={org.name}
            sub="Projects and people building under one shared organization."
            tags={<Tag dot={false}>Organization</Tag>}
          />
        </div>
        <OrganizationNav
          slug={org.slug}
          active="overview"
          projectCount={projects.length}
          memberCount={members.length}
        />

        <div className="td-split mt-2">
          <div>
            <Group
              id="organization-projects-title"
              title="Projects"
              count={projects.length}
              href={`/o/${org.slug}/projects`}
              hrefLabel="All projects"
            >
              {projects.length > 0 ? (
                <ul className="td-list">
                  {projects.slice(0, 6).map((project) => (
                    <ProjectListItem key={project.id} project={project} href={`/projects/${project.slug}`} />
                  ))}
                </ul>
              ) : (
                <Empty
                  title="No organization projects are visible to you."
                  body="Projects appear here when this organization has one you can open."
                />
              )}
            </Group>

            <Group
              id="organization-members-title"
              title="Members"
              count={members.length}
              href={`/o/${org.slug}/members`}
              hrefLabel="All members"
            >
              {members.length > 0 ? (
                <OrganizationMemberList
                  members={sortedMembers.slice(0, 6)}
                  viewer={user ? { id: user.id, username: user.username } : null}
                />
              ) : (
                <Empty
                  title="No organization members are listed."
                  body="Members appear here when they belong to this organization."
                />
              )}
            </Group>
          </div>

          <aside aria-label="Organization properties" className="mt-6">
            <dl className="td-props">
              <dt>Address</dt>
              <dd className="font-mono">/o/{org.slug}</dd>
              <dt>Projects</dt>
              <dd>{plural(projects.length, 'visible project')}</dd>
              <dt>Members</dt>
              <dd>{plural(members.length, 'member')}</dd>
            </dl>
          </aside>
        </div>
      </main>
    </SiteFrame>
  );
}
