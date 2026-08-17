import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectMembers } from '../../../../lib/scoped';

export default async function MembersPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, members } = await loadOrNotFound(() => listProjectMembers(app, projectSlug, user?.id ?? null));
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Members</h1>
      <p className="text-[var(--text-secondary)]">{members.length} members on {project.name}.</p>
      <ul className="mt-4">
        {members.map((member) => (
          <li key={member.userId}>
            {member.displayName} · {member.role}
            {member.sponsored ? ' · sponsored' : ''}
          </li>
        ))}
      </ul>
    </main>
  );
}
