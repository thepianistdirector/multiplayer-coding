import Link from 'next/link';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { getPublicProfile } from '../../../lib/scoped';

export default async function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const app = await getApp();
  const profile = await loadOrNotFound(() => getPublicProfile(app, username));
  return (
    <main className="p-6">
      <h1 className="text-2xl font-semibold">{profile.displayName}</h1>
      <p>@{profile.username}</p>
      <p className="mt-2 text-[var(--text-secondary)]">{profile.bio}</p>
      <ul className="mt-4">
        {profile.projects.map((project) => (
          <li key={project.id}>
            <Link href={`/projects/${project.slug}`}>{project.name}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
