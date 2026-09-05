import Link from 'next/link';
import { Empty } from '../../../../components/tanduna/Empty';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { Icon } from '../../../../components/tanduna/Icon';
import { ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { OrganizationMemberList, sortOrganizationMembers } from '../../../../components/tanduna/OrganizationMemberList';
import { OrganizationNav } from '../../../../components/tanduna/OrganizationNav';
import { loadOrgWorkspace } from '../../../../lib/load-org';

export default async function OrgMembers({ params }: { params: Promise<{ orgSlug: string }> }) {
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
              <Link href={`/o/${org.slug}`}>{org.name}</Link>
            </li>
            <li>
              <Icon name="chevron-right" size={12} className="td-crumb-sep" />
              <span aria-current="page">Members</span>
            </li>
          </ol>
        </nav>

        <div className="mt-4">
          <ContentTitle
            title="Members"
            count={members.length}
            sub={`People in ${org.name}, ordered by organization role. Roles are managed elsewhere.`}
          />
        </div>
        <OrganizationNav
          slug={org.slug}
          active="members"
          projectCount={projects.length}
          memberCount={members.length}
        />

        <Group id="all-organization-members-title" title="All members" count={members.length}>
          {members.length > 0 ? (
            <OrganizationMemberList
              members={sortedMembers}
              viewer={user ? { id: user.id, username: user.username } : null}
            />
          ) : (
            <Empty
              title="No organization members are listed."
              body="Members appear here when they belong to this organization."
            />
          )}
        </Group>
      </main>
    </SiteFrame>
  );
}
