/**
 * Reconstruct old publication histories in disposable test databases. Only suites that
 * need these states opt into this fixture. Its reads use the ordinary application and
 * its writers use the historical transactions with the original actor permissions.
 * The retired reviewer accepts injected transports only.
 */
import type { ProposalAnalysisUpdateInput, ProposalPollInput } from '@multiplayer/domain';
import { defaultAdapters, type AppAdapters } from '../../../src/app.js';
import { PgApp } from '../../../src/pg/app.js';
import { seedApp } from '../../../src/seed.js';
import { createTestApp } from '../test-app.js';
import { openPgHarness } from '../../pg/harness.js';
import type { SaveTaskPublicationDraftInput, SubmitTaskPublicationDraftInput, SubmitTaskPublicationInput, TaskPublicationDraft, TaskPublicationReviewRecovery } from './history-types.js';
import type { TaskPublicationReviewAdapter } from './review.js';
import * as governance from './polls.js';
import * as publicationDrafts from './draft-storage.js';
import * as taskPublications from './publication-storage.js';

interface HistoryAdapters extends AppAdapters {
  taskPublicationReview?: TaskPublicationReviewAdapter;
  taskPublicationReviewRecovery?: TaskPublicationReviewRecovery;
}

export function historyAdapters(): HistoryAdapters {
  return defaultAdapters();
}

export class PlanHistoryFixture extends PgApp {
  declare readonly adapters: HistoryAdapters;

  createProposal(userId: string, projectId: string, title: string, body: string, poll?: ProposalPollInput) {
    return governance.createProposal(this, userId, projectId, title, body, poll);
  }
  updateProposalAnalysis(userId: string, proposalId: string, input: ProposalAnalysisUpdateInput) {
    return governance.updateProposalAnalysis(this, userId, proposalId, input);
  }
  openVote(userId: string, proposalId: string) {
    return governance.openVote(this, userId, proposalId);
  }
  vote(userId: string, proposalId: string, option: string) {
    return governance.vote(this, userId, proposalId, option);
  }
  decideProposal(userId: string, proposalId: string, approved: boolean, approvedOptionKey?: string) {
    return governance.decideProposal(this, userId, proposalId, approved, approvedOptionKey);
  }

  getTaskPublicationDraft(projectSlug: string, proposalId: string, viewerId: string | null): Promise<TaskPublicationDraft | null> {
    return publicationDrafts.getTaskPublicationDraft(this, projectSlug, proposalId, viewerId);
  }
  saveTaskPublicationDraft(userId: string, projectId: string, input: SaveTaskPublicationDraftInput) {
    return publicationDrafts.saveTaskPublicationDraft(this, userId, projectId, input);
  }
  submitTaskPublicationDraft(userId: string, projectId: string, input: SubmitTaskPublicationDraftInput) {
    return publicationDrafts.submitTaskPublicationDraft(this, userId, projectId, input);
  }

  submitTaskPublication(userId: string, projectId: string, input: SubmitTaskPublicationInput) {
    return taskPublications.submitTaskPublication(this, userId, projectId, input);
  }
  reviewTaskPublication(userId: string, publicationId: string, expectedReviewStatus?: 'FAILED') {
    return taskPublications.reviewTaskPublication(this, userId, publicationId, expectedReviewStatus);
  }
  getTaskPublication(projectSlug: string, publicationId: string, viewerId: string | null) {
    return taskPublications.getTaskPublication(this, projectSlug, publicationId, viewerId);
  }

  getScopedProposal(projectSlug: string, proposalId: string, userId: string | null) {
    return governance.getScopedProposal(this, projectSlug, proposalId, userId);
  }

  listProjectProposals(projectSlug: string, viewerId: string | null) {
    return governance.listProjectProposals(this, projectSlug, viewerId);
  }
  getScopedProposalView(projectSlug: string, proposalId: string, viewerId: string | null) {
    return governance.getScopedProposalView(this, projectSlug, proposalId, viewerId);
  }
}

export async function createHistoryApp(options: { adapters?: HistoryAdapters } = {}) {
  const app = await createTestApp(options);
  if (!(app instanceof PgApp)) throw new Error('Historical publications require the PostgreSQL fixture');
  return new PlanHistoryFixture(app);
}

export async function createSeededHistoryApp(options: { adapters?: HistoryAdapters } = {}) {
  return seedApp(await createHistoryApp(options), { connectRepositories: false });
}

export async function openHistoryHarness() {
  const harness = await openPgHarness();
  return { ...harness, app: new PlanHistoryFixture(harness.app) };
}

export type HistoryHarness = Awaited<ReturnType<typeof openHistoryHarness>>;
