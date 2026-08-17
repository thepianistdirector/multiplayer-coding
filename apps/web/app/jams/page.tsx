import Link from 'next/link';
import { getApp } from '../../lib/app-instance';
import { listPublicJams } from '../../lib/scoped';

export default async function JamsPage() {
  const app = await getApp();
  const jams = await listPublicJams(app);
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-3xl font-semibold">Build Jams</h1>
      <ul className="mt-6 space-y-3">
        {jams.map((jam) => (
          <li key={jam.id} className="rounded-panel border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <Link href={`/jams/${jam.slug}`} className="text-xl font-medium">
              {jam.name}
            </Link>
            <p className="text-[var(--text-secondary)]">{jam.description}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
