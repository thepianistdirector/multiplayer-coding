import Link from 'next/link';
import type { OrgMemberSummary } from '../../lib/scoped';
import { Avatar } from './Avatar';
import { Tag } from './Tag';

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
 * The organization contract exposes member ids and display names, but not their
 * usernames. Only the current viewer has a verified profile URL, so other names
 * remain text instead of becoming guessed, broken links.
 */
export function OrganizationMemberList({
  members,
  viewer,
}: {
  members: OrgMemberSummary[];
  viewer: { id: string; username: string } | null;
}) {
  return (
    <ul className="td-list">
      {members.map((member) => {
        const isViewer = member.userId === viewer?.id;
        return (
          <li key={member.userId} className="td-row">
            <Avatar name={member.displayName} />
            <div className="td-row-main">
              {isViewer && viewer ? (
                <Link href={`/u/${viewer.username}`} className="td-row-title">
                  {member.displayName}
                  <span className="ml-2 text-[12px] font-normal text-[var(--text-muted)]">you</span>
                </Link>
              ) : (
                <p className="td-row-title m-0">{member.displayName}</p>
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
