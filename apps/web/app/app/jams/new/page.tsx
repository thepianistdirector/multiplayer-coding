import { redirect } from 'next/navigation';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';

async function create(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const jam = await loadOrNotFound(() =>
    app.createJam(user.id, {
      slug: String(formData.get('slug')),
      name: String(formData.get('name')),
      description: String(formData.get('description')),
      startsAt: Date.now(),
      endsAt: Date.now() + 14 * 86400000,
    }),
  );
  await saveApp(app);
  redirect(`/jams/${jam.slug}`);
}

export default async function NewJam() {
  await requireActor();
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">New Build Jam</h1>
      <form action={create} className="mt-4 grid max-w-lg gap-2">
        <input name="name" placeholder="Name" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <input name="slug" placeholder="slug" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <textarea name="description" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">Create</button>
      </form>
    </main>
  );
}
