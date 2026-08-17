import Link from 'next/link';
import { OrgNav } from '../../../../components/OrgNav';
import { loadOrgWorkspace } from '../../../../lib/load-org';

export default async function OrgProjects({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { org, projects } = await loadOrgWorkspace(orgSlug);
  return (
    <main className="p-6">
      <OrgNav slug={org.slug} />
      <h1 className="text-xl font-semibold">{org.name} projects</h1>
      <ul className="mt-4">
        {projects.map((project) => (
          <li key={project.id}>
            <Link href={`/p/${project.slug}`}>
              {project.name} · {project.visibility}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
