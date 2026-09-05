import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { Empty } from '../../../../../../components/tanduna/Empty';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import {
  ManualAnalysisSection,
  PollAnalysisRequest,
} from '../../../../../../components/tanduna/PollAnalysisRequest';
import { ProposalAnalysisForm } from '../../../../../../components/tanduna/ProposalAnalysisForm';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import {
  initialProposalAnalysisValues,
  readProposalAnalysisFormValues,
  validateProposalAnalysisForm,
  type ProposalAnalysisFormState,
} from '../../../../../../lib/proposal-analysis-form';
import { getScopedProposalView } from '../../../../../../lib/scoped';

function proposalPath(slug: string, proposalId: string): string {
  return `/p/${slug}/proposals/${proposalId}`;
}

/** Focus target for "Continue manual editing"; the saved-analysis form renders inside it. */
const MANUAL_EDITOR_ID = 'manual-analysis';

async function updateAnalysisAction(
  _previous: ProposalAnalysisFormState,
  formData: FormData,
): Promise<ProposalAnalysisFormState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const proposalId = String(formData.get('proposalId'));
  const current = await loadOrNotFound(() => getScopedProposalView(app, slug, proposalId, user.id));
  const optionContexts = current.options.map((option) => ({
    key: option.key,
    label: option.label,
    explanation: option.explanation,
    estimatedTokens: option.estimatedTokens,
    estimatedDeveloperMinutes: option.estimatedDeveloperMinutes,
    risks: option.risks,
  }));
  const values = readProposalAnalysisFormValues(
    formData,
    optionContexts.map((option) => option.key),
  );
  const validation = validateProposalAnalysisForm(values, optionContexts);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };

  const updated = await app.updateProposalAnalysis(user.id, proposalId, validation.input).then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!updated.ok) {
    if (
      isDomainError(updated.error) &&
      (updated.error.code === 'CONFLICT' || updated.error.code === 'INVALID_STATE')
    ) {
      return {
        status: 'rejected',
        reason: 'stale',
        message:
          'Someone changed this proposal, or voting opened, before the save reached the server. Nothing from this draft was applied. Reload the poll to see the current revision.',
        values,
      };
    }
    if (isDomainError(updated.error)) {
      return {
        status: 'rejected',
        reason: 'server',
        message: updated.error.message,
        values,
      };
    }
    throw updated.error;
  }

  await saveApp(app);
  const path = proposalPath(slug, proposalId);
  revalidatePath(path);
  revalidatePath(`/p/${slug}/proposals`);
  revalidatePath(`/p/${slug}`);
  redirect(`${path}?notice=analysis-saved`);
}

export default async function ProposalAnalysisPage({
  params,
}: {
  params: Promise<{ projectSlug: string; proposalId: string }>;
}) {
  const { projectSlug, proposalId } = await params;
  const user = await requireActor();
  const app = await getApp();
  const { project, proposal, options, canMaintain } = await loadOrNotFound(() =>
    getScopedProposalView(app, projectSlug, proposalId, user.id),
  );
  const canEdit =
    proposal.status === 'DISCUSSION' &&
    (proposal.authorUserId === user.id || canMaintain);
  const path = proposalPath(project.slug, proposal.id);

  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: 'Proposals', href: `/p/${project.slug}/proposals` },
          { label: proposal.title, href: path },
          { label: 'Edit analysis' },
        ]}
      />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="Edit analysis"
          sub={`Update decision context for “${proposal.title}” before voting opens.`}
        />
        {canEdit ? (
          <>
            <PollAnalysisRequest
              projectSlug={project.slug}
              proposalId={proposal.id}
              proposalRevision={proposal.revision}
              optionCount={options.length}
              pollPath={path}
              manualEditorId={MANUAL_EDITOR_ID}
            />
            <ManualAnalysisSection id={MANUAL_EDITOR_ID}>
              <ProposalAnalysisForm
                action={updateAnalysisAction}
                slug={project.slug}
                proposalId={proposal.id}
                proposalTitle={proposal.title}
                proposalBody={proposal.body}
                optionContexts={options}
                initialValues={initialProposalAnalysisValues(proposal.revision, options, proposal.advisory)}
              />
            </ManualAnalysisSection>
          </>
        ) : (
          <div className="mt-6">
            <Empty
              title={proposal.status === 'DISCUSSION' ? 'You cannot edit this analysis.' : 'Analysis is frozen.'}
              body={
                proposal.status === 'DISCUSSION'
                  ? 'Only the proposal author or a project maintainer can update analysis during discussion.'
                  : 'Analysis can change during discussion only. The saved poll stays fixed once voting opens.'
              }
              actions={
                <Link href={path} className="td-btn td-btn-sm">
                  Return to poll
                </Link>
              }
            />
          </div>
        )}
      </main>
    </>
  );
}
