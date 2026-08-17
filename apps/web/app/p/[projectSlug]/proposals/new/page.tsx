import { redirect } from 'next/navigation';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';

async function create(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const { project, proposal } = await loadOrNotFound(async () => {
    const found = await app.getPublicProject(String(formData.get('slug')), user.id);
    return {
      project: found,
      proposal: await app.createProposal(
        user.id,
        found.id,
        String(formData.get('title')),
        String(formData.get('body')),
      ),
    };
  });
  await saveApp(app);
  redirect(`/p/${project.slug}/proposals/${proposal.id}`);
}

export default async function NewProposal({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">New proposal</h1>
      <form action={create} className="mt-4 grid max-w-lg gap-2">
        <input type="hidden" name="slug" value={projectSlug} />
        <input name="title" placeholder="Title" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <textarea name="body" placeholder="Body" className="rounded-control bg-[var(--bg-elevated)] px-3 py-2" />
        <p className="text-sm text-[var(--text-muted)]">
          Votes determine attention. Pledges demonstrate commitment. Maintainers determine acceptance.
        </p>
        <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">Open discussion</button>
      </form>
    </main>
  );
}
