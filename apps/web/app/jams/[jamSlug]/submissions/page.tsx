import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { getJamBySlug } from '../../../../lib/scoped';

export default async function JamGallery({ params }: { params: Promise<{ jamSlug: string }> }) {
  const { jamSlug } = await params;
  const app = await getApp();
  const { jam, gallery } = await loadOrNotFound(() => getJamBySlug(app, jamSlug));
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-2xl font-semibold">{jam.name} gallery</h1>
      <div className="mt-6 grid gap-3 md:grid-cols-2">
        {gallery.map((item) => (
          <article key={item.id} className="rounded-panel bg-[var(--bg-surface)] p-4">
            <h2 className="font-medium">{item.title}</h2>
            <p className="text-sm text-[var(--text-muted)]">{item.demoUrl}</p>
            <p>Score {item.averageScore}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
