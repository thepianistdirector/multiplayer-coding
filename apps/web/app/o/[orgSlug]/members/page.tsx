import { OrgNav } from '../../../../components/OrgNav';
import { loadOrgWorkspace } from '../../../../lib/load-org';

export default async function OrgMembers({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { org, members } = await loadOrgWorkspace(orgSlug);
  return (
    <main className="p-6">
      <OrgNav slug={org.slug} />
      <h1 className="text-xl font-semibold">{org.name} members</h1>
      <ul className="mt-4">
        {members.map((member) => (
          <li key={member.userId}>
            {member.displayName} · {member.role}
          </li>
        ))}
      </ul>
    </main>
  );
}
