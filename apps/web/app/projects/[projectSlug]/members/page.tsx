import Link from 'next/link';
import { authReturnEntry } from '../../../../lib/auth-return';
import { Avatar } from '../../../../components/tanduna/Avatar';
import { Empty } from '../../../../components/tanduna/Empty';
import { ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { Tag } from '../../../../components/tanduna/Tag';
import { isMaintainerRole, roleLabel, roleRank } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { publicProfilePath } from '../../../../lib/profile-form';
import { listProjectMembers, type MemberSummary } from '../../../../lib/scoped';
import { setCoMaintainerAction } from './actions';
import { projectSectionMetadata } from '../../../../lib/page-title';
import type { Metadata } from 'next';

export async function generateMetadata({ params }: { params: Promise<{ projectSlug: string }> }): Promise<Metadata> {
  return projectSectionMetadata('Members', (await params).projectSlug);
}

const NOTICE: Record<string, { tone: string; text: string }> = {
  added: { tone: 'success', text: 'Maintainer added. They can publish quests now.' },
  removed: { tone: 'accent', text: 'Maintainer removed. They are still a member.' },
  'no-user': { tone: 'danger', text: 'No Tanduna account has that username. Ask them to sign in once, then add them.' },
  refused: { tone: 'danger', text: 'That role cannot be changed.' },
};

/** `ownerOf` is the project slug when the viewer owns it, and null for everyone else. */
function MemberRows({ members, viewerId, ownerOf }: { members: MemberSummary[]; viewerId: string | null; ownerOf: string | null }) {
  return (
    <ul className="td-list">
      {members.map((member) => (
        <li key={member.userId} className="td-row">
          <Avatar name={member.displayName} />
          {/* One name and a short tag: a 112px start keeps one tag beside the name on phones; two tags still wrap. */}
          <div className="td-row-main basis-28">
            <p className="td-row-title m-0">
              {member.username ? (
                <Link href={publicProfilePath(member.username)} className="td-link">
                  {member.displayName}
                </Link>
              ) : (
                member.displayName
              )}
              {member.userId === viewerId ? <span className="ml-2 text-[12px] font-normal text-[var(--text-muted)]">you</span> : null}
            </p>
          </div>
          <div className="td-row-meta">
            {member.sponsored ? <Tag tone="muted">Sponsored</Tag> : null}
            <Tag tone={isMaintainerRole(member.role) ? 'accent' : 'neutral'}>{roleLabel(member.role)}</Tag>
            {ownerOf && member.role === 'MAINTAINER' ? (
              <form action={setCoMaintainerAction}>
                <input type="hidden" name="slug" value={ownerOf} />
                <input type="hidden" name="userId" value={member.userId} />
                <input type="hidden" name="maintainer" value="false" />
                <button type="submit" className="td-btn td-btn-sm" aria-label={`Remove ${member.displayName} as maintainer`}>
                  Remove
                </button>
              </form>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function MembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug } = await params;
  const { notice } = await searchParams;
  const shown = typeof notice === 'string' ? NOTICE[notice] : undefined;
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
  const ownerOf = viewerId === project.ownerUserId ? project.slug : null;

  return (
    <>
      <main className="td-content td-content-wide">
        {shown ? (
          <p role="status" className="td-notice mb-4" data-tone={shown.tone}>
            {shown.text}
          </p>
        ) : null}
        <ContentTitle
          title="Members"
          count={members.length}
          actions={
            !membership ? (
              <Link href={user ? `/projects/${project.slug}` : authReturnEntry('/auth/sign-in', `/projects/${project.slug}`)} className="td-btn td-btn-sm">
                {user ? 'Join' : 'Sign in'}
              </Link>
            ) : undefined
          }
        />
        {members.length === 0 ? (
          <div className="mt-6">
            <Empty title="No members yet." />
          </div>
        ) : (
          <>
            <Group id="maintainers-title" title="Maintainers" count={maintainers.length}>
              {maintainers.length > 0 ? (
                <MemberRows members={maintainers} viewerId={viewerId} ownerOf={ownerOf} />
              ) : (
                <p className="td-more">No maintainers listed.</p>
              )}
              {ownerOf ? (
                <form action={setCoMaintainerAction} className="mt-4 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="slug" value={ownerOf} />
                  <input type="hidden" name="maintainer" value="true" />
                  <div className="min-w-0 flex-1 basis-56">
                    <label className="td-label" htmlFor="co-maintainer">Add a co-maintainer</label>
                    <input
                      id="co-maintainer"
                      name="username"
                      required
                      maxLength={64}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="Their Tanduna username"
                      aria-describedby="co-maintainer-hint"
                      className="td-input w-full"
                    />
                  </div>
                  <button type="submit" className="td-btn td-btn-primary">Add maintainer</button>
                  <p id="co-maintainer-hint" className="td-muted w-full text-sm">
                    Maintainers can publish quests, edit them and mark them done.
                  </p>
                </form>
              ) : null}
            </Group>
            <Group id="members-title" title="Members" count={others.length}>
              {others.length > 0 ? (
                <MemberRows members={others} viewerId={viewerId} ownerOf={ownerOf} />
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
