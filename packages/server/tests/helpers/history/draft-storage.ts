import { DomainError } from '@multiplayer/domain';
import { now } from '../../../src/ids.js';
import { planningError } from '../../../src/planning-errors.js';
import { draftSubmission, draftTaskIds, normalizeDraftPlan, requireDraftRevision, requireDraftTasks, requireEditableDraftPoll } from './drafts.js';
import type { SaveTaskPublicationDraftInput, SubmitTaskPublicationDraftInput, TaskPublicationDraft } from './history-types.js';
import type { PgContext, PoolClient } from '../../../src/pg/client.js';
import { withActor } from '../../../src/pg/client.js';
import { asEpoch, loadVisibleProjectBySlug, requireCapPg } from '../../../src/pg/authz.js';
import { mapProposal } from './polls.js';
import { mapTask } from '../../../src/pg/governance.js';
import { publicationForProposal, submitTaskPublication } from './publication-storage.js';

function mapDraft(row: Record<string, unknown>): TaskPublicationDraft {
  return { projectId: String(row.project_id), proposalId: String(row.proposal_id), revision: Number(row.revision),
    plan: row.plan as TaskPublicationDraft['plan'], updatedBy: String(row.updated_by), updatedAt: asEpoch(row.updated_at) };
}
async function loadDraft(tx: PoolClient, projectId: string, proposalId: string) {
  const rows = await tx.query('SELECT * FROM task_publication_drafts WHERE project_id = $1 AND proposal_id = $2', [projectId, proposalId]);
  return rows.rows[0] ? mapDraft(rows.rows[0] as Record<string, unknown>) : null;
}
async function lockPoll(tx: PoolClient, projectId: string, proposalId: string) {
  const rows = await tx.query('SELECT * FROM proposals WHERE project_id = $1 AND id = $2 FOR UPDATE', [projectId, proposalId]);
  if (!rows.rows[0]) throw planningError('NOT_FOUND', 'Poll not found', 'proposalId', 'tanduna.proposals.list');
  return mapProposal(rows.rows[0] as Record<string, unknown>);
}
export async function getTaskPublicationDraft(ctx: PgContext, slug: string, proposalId: string, viewerId: string | null) {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    if (!viewerId) throw new DomainError('NOT_FOUND', 'Roadmap draft not found');
    try { await requireCapPg(tx, viewerId, project.id, 'task.create'); }
    catch (error) {
      if (error instanceof DomainError && error.code === 'FORBIDDEN') throw new DomainError('NOT_FOUND', 'Roadmap draft not found');
      throw error;
    }
    const poll = await tx.query('SELECT id FROM proposals WHERE project_id = $1 AND id = $2', [project.id, proposalId]);
    if (!poll.rows[0]) throw planningError('NOT_FOUND', 'Poll not found', 'proposalId', 'tanduna.proposals.list');
    return loadDraft(tx, project.id, proposalId);
  });
}
export async function saveTaskPublicationDraft(ctx: PgContext, userId: string, projectId: string, supplied: SaveTaskPublicationDraftInput) {
  const input = structuredClone(supplied);
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'task.create');
    const poll = await lockPoll(tx, projectId, input.proposalId);
    requireEditableDraftPoll(poll, Boolean(await publicationForProposal(tx, poll.id)));
    const current = await loadDraft(tx, projectId, poll.id);
    requireDraftRevision(current, input.expectedRevision);
    const plan = normalizeDraftPlan(input.plan, current);
    if (plan.optionKey !== null) {
      const option = await tx.query('SELECT id FROM proposal_options WHERE proposal_id = $1 AND option_key = $2', [poll.id, plan.optionKey]);
      if (!option.rows[0]) throw planningError('INVALID_INPUT', `Option ${plan.optionKey} is not on this poll`, 'plan.optionKey', 'tanduna.proposals.get');
    }
    const selected = draftTaskIds(plan);
    const rows = await tx.query('SELECT * FROM tasks WHERE project_id = $1 AND id = ANY($2::text[]) ORDER BY id FOR UPDATE', [projectId, selected]);
    const tasks = rows.rows.map((row) => mapTask(row as Record<string, unknown>));
    const entries = await tx.query('SELECT task_id, state, publication_id FROM task_publication_entries WHERE task_id = ANY($1::text[])', [selected]);
    requireDraftTasks(plan, projectId, tasks, (id) => {
      const row = entries.rows.find((row) => row.task_id === id);
      return row ? { state: String(row.state), publicationId: row.publication_id == null ? null : String(row.publication_id) } : undefined;
    });
    const result = await tx.query(`INSERT INTO task_publication_drafts(project_id, proposal_id, revision, plan, updated_by, updated_at)
      VALUES ($1,$2,$3,$4::jsonb,$5,$6) ON CONFLICT (proposal_id) DO UPDATE
      SET revision=EXCLUDED.revision, plan=EXCLUDED.plan, updated_by=EXCLUDED.updated_by, updated_at=EXCLUDED.updated_at RETURNING *`,
    [projectId, poll.id, (current?.revision ?? 0) + 1, JSON.stringify(plan), userId, now()]);
    return mapDraft(result.rows[0] as Record<string, unknown>);
  });
}
export async function submitTaskPublicationDraft(ctx: PgContext, userId: string, projectId: string, supplied: SubmitTaskPublicationDraftInput) {
  const input = structuredClone(supplied);
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'task.create');
    await lockPoll(tx, projectId, input.proposalId);
    const draft = await loadDraft(tx, projectId, input.proposalId);
    requireDraftRevision(draft, input.expectedDraftRevision, 'expectedDraftRevision');
    if (!draft) throw planningError('NOT_FOUND', 'No roadmap draft is saved for this poll', 'proposalId', 'tanduna.task_plans.save_draft');
    return submitTaskPublication(ctx, userId, projectId, draftSubmission(draft), tx);
  });
}
