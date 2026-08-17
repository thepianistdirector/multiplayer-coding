import { redirect } from 'next/navigation';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';

async function create(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const org = await loadOrNotFound(() =>
    app.createOrganization(user.id, {
      name: String(formData.get('name')),
      slug: String(formData.get('slug')),
    }),
  );
  await saveApp(app);
  redirect(`/o/${org.slug}`);
}

export default async function NewOrg() {
  await requireActor();
  return (
    <main className="mx-auto max-w-lg p-6">
      <h1 className="text-xl font-semibold">New Organization</h1>
      <form action={create} className="mt-4 grid gap-2">
        <input name="name" placeholder="Name" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <input name="slug" placeholder="slug" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">Create</button>
      </form>
    </main>
  );
}
