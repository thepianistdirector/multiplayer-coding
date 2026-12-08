import Link from 'next/link';
import { authReturnEntry } from '../../../../lib/auth-return';
import { Avatar } from '../../../../components/tanduna/Avatar';
import { Empty } from '../../../../components/tanduna/Empty';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { Tag } from '../../../../components/tanduna/Tag';
import { isMaintainerRole, roleLabel, roleRank } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectMembers, type MemberSummary } from '../../../../lib/scoped';

function MemberRows({ members, viewerId }: { members: MemberSummary[]; viewerId: string | null }) {
  return (
    <ul className="td-list">
      {members.map((member) => (
        <li key={member.userId} className="td-row">
          <Avatar name={member.displayName} />
          {/* One name and a short tag: a 112px start keeps one tag beside the name on phones; two tags still wrap. */}
          <div className="td-row-main basis-28">
            <p className="td-row-title m-0">
              {member.displayName}
              {member.userId === viewerId ? <span className="ml-2 text-[12px] font-normal text-[var(--text-muted)]">you</span> : null}
            </p>
          </div>
          <div className="td-row-meta">
            {member.sponsored ? <Tag tone="muted">Sponsored</Tag> : null}
            <Tag tone={isMaintainerRole(member.role) ? 'accent' : 'neutral'}>{roleLabel(member.role)}</Tag>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function MembersPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const { project, members } = await loadOrNotFound(() => listProjectMembers(app, projectSlug, viewerId));
  const sorted = [...members].sort(
    (a, b) => roleRank(a.role) - roleRank(b.role) || a.displayName.localeCompare(b.displayName),
  );
  const maintainers = sorted.filter((member) => isMaintainerRole(member.role));
  const others = sorted.filter((member) => !isMaintainerRole(member.role));
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;

  return (
    <>
      <Bar
        crumbs={[{ label: project.name, href: `/p/${project.slug}` }, { label: 'Members' }]}
        actions={
          !membership ? (
            <Link href={user ? `/projects/${project.slug}` : authReturnEntry('/auth/sign-in', `/projects/${project.slug}`)} className="td-btn td-btn-sm">
              {user ? 'Join' : 'Sign in'}
            </Link>
          ) : null
        }
      />
      <main className="td-content td-content-wide">
        <ContentTitle
          title="Members"
          count={members.length}

        />
        {members.length === 0 ? (
          <div className="mt-6">
            <Empty title="No members yet." />
          </div>
        ) : (
          <>
            <Group id="maintainers-title" title="Maintainers" count={maintainers.length}>
              {maintainers.length > 0 ? (
                <MemberRows members={maintainers} viewerId={viewerId} />
              ) : (
                <p className="td-more">No maintainers listed.</p>
              )}
            </Group>
            <Group id="members-title" title="Members" count={others.length}>
              {others.length > 0 ? (
                <MemberRows members={others} viewerId={viewerId} />
              ) : (
                <p className="td-more">Only maintainers so far.</p>
              )}
            </Group>
          </>
        )}
      </main>
    </>
  );
}
