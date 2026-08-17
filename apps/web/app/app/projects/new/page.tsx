import { redirect } from 'next/navigation';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';

async function create(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() =>
    app.createProject(user.id, {
      name: String(formData.get('name')),
      slug: String(formData.get('slug')),
      tagline: String(formData.get('tagline')),
      descriptionMarkdown: String(formData.get('description')),
      visibility: String(formData.get('visibility')) as 'PUBLIC' | 'UNLISTED' | 'PRIVATE',
      kind: String(formData.get('kind')) as 'OPEN_SOURCE' | 'COMMUNITY_JAM' | 'PRIVATE_COMMERCIAL',
    }),
  );
  await saveApp(app);
  redirect(`/p/${project.slug}`);
}

export default async function NewProject() {
  await requireActor();
  return (
    <main className="mx-auto max-w-lg p-6">
      <h1 className="text-xl font-semibold">New project</h1>
      <form action={create} className="mt-4 grid gap-2">
        <input name="name" placeholder="Name" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <input name="slug" placeholder="slug" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <input name="tagline" placeholder="Tagline" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <textarea name="description" placeholder="Description" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <select name="visibility" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2">
          <option>PUBLIC</option>
          <option>UNLISTED</option>
          <option>PRIVATE</option>
        </select>
        <select name="kind" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2">
          <option>OPEN_SOURCE</option>
          <option>COMMUNITY_JAM</option>
          <option>PRIVATE_COMMERCIAL</option>
        </select>
        <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">Create</button>
      </form>
    </main>
  );
}
