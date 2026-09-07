import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { capabilitiesForProjectRole, isDomainError } from '@multiplayer/domain';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../components/tanduna/LocationBar';
import { PollProposalForm } from '../../../../../components/tanduna/PollProposalForm';
import { roleLabel } from '../../../../../components/tanduna/labels';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import {
  POLICY_ROLES,
  readProposalFormValues,
  validateProposalForm,
  type ProposalFormState,
} from '../../../../../lib/poll-form';

async function createProposalAction(_previous: ProposalFormState, formData: FormData): Promise<ProposalFormState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const values = readProposalFormValues(formData);
  const validation = validateProposalForm(values);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };
  const { title, body, poll } = validation.input;
  const project = await loadOrNotFound(() => app.getPublicProject(slug, user.id));
  const created = await loadOrNotFoundAsync(() => app.createProposal(user.id, project.id, title, body, poll)).then(
    (proposal) => ({ ok: true as const, proposal }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    // The server's own normalization is authoritative; show its reason and keep the input.
    if (isDomainError(created.error) && created.error.code === 'INVALID_INPUT') {
      return { status: 'rejected', message: created.error.message, values };
    }
    throw created.error;
  }
  await saveApp(app);
  revalidatePath(`/p/${slug}/proposals`);
  revalidatePath(`/p/${slug}`);
  redirect(`/p/${slug}/proposals/${created.proposal.id}`);
}

export default async function NewProposal({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  const capabilities = await app.capabilitiesFor(user.id, project);
  const canCreate = capabilities.has('proposal.create');
  const eligibleRoles = POLICY_ROLES.filter((role) => capabilitiesForProjectRole(role).has('channel.write')).map(
    roleLabel,
  );

  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: 'Proposals', href: `/p/${project.slug}/proposals` },
          { label: 'New proposal' },
        ]}
      />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="New proposal"
          sub="State the decision and lay out the options side by side."
        />
        {canCreate ? (
          <PollProposalForm action={createProposalAction} slug={project.slug} eligibleRoles={eligibleRoles} />
        ) : (
          <div className="mt-6">
            <Empty
              title="Your current role cannot open proposals."
              body={`Ask a maintainer of ${project.name} about a contributor role.`}
              actions={
                <Link href={`/projects/${project.slug}`} className="td-btn td-btn-sm">
                  About {project.name}
                </Link>
              }
            />
          </div>
        )}
      </main>
    </>
  );
}
