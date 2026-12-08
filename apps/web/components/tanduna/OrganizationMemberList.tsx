import Link from 'next/link';
import { memberProfileHref } from '../../lib/organization-project-form';
import type { OrgMemberSummary } from '../../lib/scoped';
import { Avatar } from './Avatar';
import { Tag } from './Tag';

export { memberProfileHref };

const ROLE_ORDER: Record<string, number> = {
  ORG_OWNER: 0,
  ORG_ADMIN: 1,
  ORG_BILLING_ADMIN: 2,
  ORG_MEMBER: 3,
  ORG_GUEST: 4,
};

const ROLE_LABEL: Record<string, string> = {
  ORG_OWNER: 'Owner',
  ORG_ADMIN: 'Admin',
  ORG_BILLING_ADMIN: 'Billing admin',
  ORG_MEMBER: 'Member',
  ORG_GUEST: 'Guest',
};

function roleLabel(role: string): string {
  const known = ROLE_LABEL[role];
  if (known) return known;
  const words = role.replace(/^ORG_/, '').toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function sortOrganizationMembers(members: OrgMemberSummary[]): OrgMemberSummary[] {
  return [...members].sort(
    (a, b) =>
      (ROLE_ORDER[a.role] ?? 99) - (ROLE_ORDER[b.role] ?? 99) ||
      a.displayName.localeCompare(b.displayName),
  );
}

/**
 * Members in role order. A row is a link only when the projection carries the
 * member's username; otherwise the name stays plain text, including for the
 * viewer. The viewer's own row is marked as such whether or not it links.
 */
export function OrganizationMemberList({
  members,
  viewer,
}: {
  members: OrgMemberSummary[];
  /** The current viewer, to decorate their own row. Only `id` is read. */
  viewer: { id: string; username?: string | null } | null;
}) {
  return (
    <ul className="td-list">
      {members.map((member) => {
        const isViewer = viewer !== null && member.userId === viewer.id;
        const href = memberProfileHref(member.username);
        const you = isViewer ? <span className="ml-2 text-[12px] font-normal text-[var(--text-muted)]">you</span> : null;
        return (
          <li key={member.userId} className="td-row">
            <Avatar name={member.displayName} />
            {/* One name and a short tag: a 112px start keeps one tag beside the name on phones; two tags still wrap. */}
            <div className="td-row-main basis-28">
              {href ? (
                <Link href={href} className="td-row-title">
                  {member.displayName}
                  {you}
                </Link>
              ) : (
                <p className="td-row-title m-0">
                  {member.displayName}
                  {you}
                </p>
              )}
            </div>
            <div className="td-row-meta">
              <Tag tone={member.role === 'ORG_OWNER' || member.role === 'ORG_ADMIN' ? 'accent' : 'neutral'}>
                {roleLabel(member.role)}
              </Tag>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
