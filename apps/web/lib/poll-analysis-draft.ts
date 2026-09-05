import { DomainError } from '@multiplayer/domain';
import type {
  AppContract,
  PollAnalysisRequest,
  PollAnalysisResult,
  ScopedProposalView,
} from '@multiplayer/server';
import { getPollAnalysisHost, type PollAnalysisHost } from './poll-analysis-host';

export interface PollAnalysisDraftProvenance {
  source: 'saved-proposal';
  projectId: string;
  projectSlug: string;
  proposalId: string;
  proposalRevision: number;
  optionKeys: string[];
}

export type PollAnalysisDraftResult = PollAnalysisResult & {
  proposalRevision: number;
  provenance: PollAnalysisDraftProvenance;
};

export interface RequestPollAnalysisDraftOptions {
  app: Pick<AppContract, 'getScopedProposalView'>;
  projectSlug: string;
  proposalId: string;
  viewerId: string;
  signal?: AbortSignal;
  host?: PollAnalysisHost;
}

function analysisRequest(view: ScopedProposalView): PollAnalysisRequest {
  return {
    title: view.proposal.title,
    body: view.proposal.body,
    context: JSON.stringify({
      source: 'saved-proposal',
      project: {
        id: view.project.id,
        slug: view.project.slug,
        name: view.project.name,
      },
      proposal: {
        id: view.proposal.id,
        revision: view.proposal.revision,
        status: view.proposal.status,
      },
      currentAnalysis: {
        advisory: view.proposal.advisory ? { ...view.proposal.advisory } : null,
      },
    }),
    options: view.options.map((option) => ({
      key: option.key,
      label: option.label,
      explanation: option.explanation,
      estimatedTokens: option.estimatedTokens ? { ...option.estimatedTokens } : null,
      estimatedDeveloperMinutes: option.estimatedDeveloperMinutes
        ? { ...option.estimatedDeveloperMinutes }
        : null,
      risks: [...option.risks],
    })),
  };
}

/** Reads one saved proposal snapshot and asks the review-only host to analyze it. */
export async function requestPollAnalysisDraft({
  app,
  projectSlug,
  proposalId,
  viewerId,
  signal,
  host = getPollAnalysisHost(),
}: RequestPollAnalysisDraftOptions): Promise<PollAnalysisDraftResult> {
  const view = await app.getScopedProposalView(projectSlug, proposalId, viewerId);
  if (view.proposal.status !== 'DISCUSSION') {
    throw new DomainError('INVALID_STATE', 'Poll analysis is available before voting opens');
  }
  if (view.proposal.authorUserId !== viewerId && !view.canMaintain) {
    throw new DomainError('FORBIDDEN', 'Only the proposal author or a maintainer can request analysis');
  }

  const request = analysisRequest(view);
  const proposalRevision = view.proposal.revision;
  const provenance: PollAnalysisDraftProvenance = {
    source: 'saved-proposal',
    projectId: view.project.id,
    projectSlug: view.project.slug,
    proposalId: view.proposal.id,
    proposalRevision,
    optionKeys: request.options.map((option) => option.key),
  };
  const result = await host.analyzeDraft(request, signal);

  return {
    ...result,
    proposalRevision,
    provenance,
  };
}
