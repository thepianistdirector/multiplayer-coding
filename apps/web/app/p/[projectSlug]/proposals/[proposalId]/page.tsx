import { redirect } from 'next/navigation';
import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { getScopedProposalView } from '../../../../../lib/scoped';

async function voteAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() => app.vote(user.id, String(formData.get('proposalId')), String(formData.get('option'))));
  await saveApp(app);
}

async function openVoteAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() => app.openVote(user.id, String(formData.get('proposalId'))));
  await saveApp(app);
}

async function decideAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() =>
    app.decideProposal(user.id, String(formData.get('proposalId')), formData.get('approved') === 'yes'),
  );
  await saveApp(app);
}

async function toTaskAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const proposalId = String(formData.get('proposalId'));
  const { project, proposal } = await loadOrNotFound(() => app.getScopedProposal(slug, proposalId, user.id));
  const task = await loadOrNotFoundAsync(() =>
    app.createTask(user.id, project.id, {
      title: proposal.title,
      goal: proposal.title,
      body: proposal.body,
      acceptanceCriteria: ['Matches the accepted proposal'],
      repositoryId: null,
      baseSha: null,
      allowedPaths: ['src/**'],
      prohibitedPaths: ['.env'],
      requiredCommands: ['pnpm test'],
      networkPolicy: 'none',
      secretScope: [],
      maxExecutionPermissions: ['workspace-write'],
      expectedArtifactType: 'pull_request',
    }),
  );
  await saveApp(app);
  redirect(`/p/${slug}/tasks/${task.id}`);
}

export default async function ProposalPage({
  params,
}: {
  params: Promise<{ projectSlug: string; proposalId: string }>;
}) {
  const { projectSlug, proposalId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { proposal, yes, no, votes, canMaintain } = await loadOrNotFound(() =>
    getScopedProposalView(app, projectSlug, proposalId, user?.id ?? null),
  );
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">{proposal.title}</h1>
      <p className="mt-2 text-[var(--text-secondary)]">{proposal.body}</p>
      <div className="mt-6 grid gap-3 md:grid-cols-2">
        <section className="rounded-panel bg-[var(--bg-surface)] p-4">
          <h2 className="font-medium">Community sentiment</h2>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            {yes} yes · {no} no · {votes.length} ballots
          </p>
          {user && proposal.status === 'VOTING' ? (
            <form action={voteAction} className="mt-3 flex gap-2">
              <input type="hidden" name="proposalId" value={proposal.id} />
              <button name="option" value="yes" className="rounded-control bg-[var(--accent-primary)] px-3 py-1 text-white">
                Vote yes
              </button>
              <button name="option" value="no" className="rounded-control border border-[var(--border-strong)] px-3 py-1">
                Vote no
              </button>
            </form>
          ) : null}
        </section>
        <section className="rounded-panel bg-[var(--bg-surface)] p-4">
          <h2 className="font-medium">Maintainer decision</h2>
          <p className="mt-2">{proposal.status}</p>
          {canMaintain && proposal.status === 'DISCUSSION' ? (
            <form action={openVoteAction} className="mt-3">
              <input type="hidden" name="proposalId" value={proposal.id} />
              <button className="text-sm text-[var(--accent-secondary)]">Open vote</button>
            </form>
          ) : null}
          {canMaintain && proposal.status === 'VOTING' ? (
            <form action={decideAction} className="mt-3 flex gap-2">
              <input type="hidden" name="proposalId" value={proposal.id} />
              <button name="approved" value="yes" className="rounded-control bg-[var(--accent-primary)] px-3 py-1 text-white">
                Accept
              </button>
              <button name="approved" value="no" className="rounded-control border border-[var(--border-strong)] px-3 py-1">
                Reject
              </button>
            </form>
          ) : null}
        </section>
        <section className="rounded-panel bg-[var(--bg-surface)] p-4">
          <h2 className="font-medium">Resource commitments</h2>
          <p className="mt-2 text-sm text-[var(--text-muted)]">No credits pledged yet. Votes never start a run.</p>
        </section>
        <section className="rounded-panel bg-[var(--bg-surface)] p-4">
          <h2 className="font-medium">Execution readiness</h2>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            A popular poll is not executable authority. Convert to a task revision first.
          </p>
          {canMaintain && proposal.status === 'DECIDED_APPROVED' ? (
            <form action={toTaskAction} className="mt-3">
              <input type="hidden" name="proposalId" value={proposal.id} />
              <input type="hidden" name="slug" value={projectSlug} />
              <button className="rounded-control bg-[var(--accent-primary)] px-3 py-1 text-white">
                Create task from proposal
              </button>
            </form>
          ) : null}
        </section>
      </div>
    </main>
  );
}
