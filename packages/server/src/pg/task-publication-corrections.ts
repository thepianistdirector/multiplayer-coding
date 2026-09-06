import { DomainError } from '@multiplayer/domain';
import { parseTaskPublicationCorrectionLookup, type TaskPublicationCorrectionLookup, correctionRetry, parseTaskPublicationCorrectionInput, prepareCorrection, type CreateTaskPublicationCorrectionInput, type TaskPublicationCorrectionResult } from '../task-publication-corrections.js';
import type { TaskPublicationDraft } from '../task-publication-types.js';
import { requireCurrentPublicationSnapshot } from '../task-publications.js';
import { loadVisibleProjectBySlug, requireCapPg, asEpoch } from './authz.js';
import { mapProposal, mapProposalOption, mapTask } from './governance.js';
import { mapPublication } from './task-publications.js';
import { withActor, type PgContext } from './client.js';

export async function createTaskPublicationCorrectionDraft(ctx: PgContext, actorId: string, slug: string, supplied: CreateTaskPublicationCorrectionInput): Promise<TaskPublicationCorrectionResult> {
  const input = parseTaskPublicationCorrectionInput(supplied);
  return withActor(ctx.pool, actorId, async tx => {
    const project = await loadVisibleProjectBySlug(tx,slug,actorId);
    if (project.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE','Corrections are available for public project plans.');
    await requireCapPg(tx,actorId,project.id,'task.create');
    await requireCapPg(tx,actorId,project.id,'proposal.create');
    // Same source lock used by review transitions; serializes duplicate request keys without a new table.
    const sourceRows = await tx.query('SELECT * FROM task_publications WHERE project_id=$1 AND id=$2 FOR UPDATE',[project.id,input.sourcePublicationId]);
    if (!sourceRows.rows[0]) throw new DomainError('NOT_FOUND','Task publication not found');
    const publication = mapPublication(sourceRows.rows[0] as Record<string,unknown>);
    const priorRows = await tx.query(`SELECT * FROM task_publication_drafts WHERE project_id=$1 AND plan->'correctionSource'->>'publicationId'=$2
      AND plan->'correctionSource'->>'createdBy'=$3 AND plan->'correctionSource'->>'requestKey'=$4`,[project.id,input.sourcePublicationId,actorId,input.requestKey]);
    const drafts = priorRows.rows.map(row => ({ projectId: String(row.project_id), proposalId: String(row.proposal_id), revision: Number(row.revision), plan: row.plan as TaskPublicationDraft['plan'], updatedBy: String(row.updated_by), updatedAt: asEpoch(row.updated_at) }));
    const prior = correctionRetry(drafts,actorId,input);
    if (prior) return prior;
    const pollRows = await tx.query('SELECT * FROM proposals WHERE project_id=$1 AND id=$2',[project.id,publication.proposalId]);
    if (!pollRows.rows[0]) throw new DomainError('NOT_FOUND','Poll not found');
    const poll = mapProposal(pollRows.rows[0] as Record<string,unknown>);
    const optionRows = await tx.query('SELECT * FROM proposal_options WHERE proposal_id=$1 ORDER BY sort_order,id',[poll.id]);
    const options = optionRows.rows.map(row => mapProposalOption(row as Record<string,unknown>));
    const taskRows = await tx.query('SELECT * FROM tasks WHERE project_id=$1 AND id=ANY($2::text[])',[project.id,publication.request.snapshot.tasks.map(task => task.taskId)]);
    requireCurrentPublicationSnapshot(publication,poll,options,taskRows.rows.map(row => mapTask(row as Record<string,unknown>)));
    const records = await prepareCorrection(publication,poll,options,actorId,input);
    const p = records.proposal;
    await tx.query(`INSERT INTO proposals(id,project_id,author_user_id,title,body,status,revision,poll_mode,poll_policy,advisory,vote_opened_at,vote_snapshot,created_at)
      VALUES($1,$2,$3,$4,$5,'DISCUSSION',1,$6,$7::jsonb,NULL,NULL,'[]'::jsonb,$8)`,[p.id,p.projectId,p.authorUserId,p.title,p.body,p.pollMode,JSON.stringify(p.pollPolicy),p.createdAt]);
    for (const o of records.options) await tx.query(`INSERT INTO proposal_options(id,proposal_id,option_key,label,explanation,estimated_token_min,estimated_token_max,estimate_basis,estimate_provenance,
      estimated_developer_minutes_min,estimated_developer_minutes_max,developer_estimate_basis,developer_estimate_provenance,risks,sort_order)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)`,[o.id,o.proposalId,o.key,o.label,o.explanation,o.estimatedTokenMin,o.estimatedTokenMax,o.estimateBasis,o.estimateProvenance,o.estimatedDeveloperMinutesMin,o.estimatedDeveloperMinutesMax,o.developerEstimateBasis,o.developerEstimateProvenance,JSON.stringify(o.risks),o.sortOrder]);
    for (const t of records.tasks) await tx.query(`INSERT INTO tasks(id,project_id,title,status,revision,revision_id,revision_hash,fields,created_at,claim,model_requirement,planning_requirements,planning_source_evidence)
      VALUES($1,$2,$3,'READY',1,$4,$5,$6::jsonb,$7,NULL,$8::jsonb,$9::jsonb,$10::jsonb)`,[t.id,t.projectId,t.title,t.revisionId,t.revisionHash,JSON.stringify(t.fields),t.createdAt,t.modelRequirement === null ? null : JSON.stringify(t.modelRequirement), t.planningRequirements == null ? null : JSON.stringify(t.planningRequirements), t.planningSourceEvidence == null ? null : JSON.stringify(t.planningSourceEvidence)]);
    const d = records.draft;
    await tx.query(`INSERT INTO task_publication_drafts(project_id,proposal_id,revision,plan,updated_by,updated_at) VALUES($1,$2,1,$3::jsonb,$4,$5)`,[d.projectId,d.proposalId,JSON.stringify(d.plan),d.updatedBy,d.updatedAt]);
    return { proposalId: d.proposalId, draft: d, created: true };
  });
}

/** No mutation or source-status inference: recover only this actor's persisted operation. */
export async function getTaskPublicationCorrectionDraft(ctx: PgContext, actorId: string, slug: string, supplied: TaskPublicationCorrectionLookup): Promise<TaskPublicationCorrectionResult | null> {
  const input=parseTaskPublicationCorrectionLookup(supplied);
  return withActor(ctx.pool,actorId,async tx=>{
    const project=await loadVisibleProjectBySlug(tx,slug,actorId);
    if(project.visibility!=='PUBLIC')throw new DomainError('INVALID_STATE','Corrections are available for public project plans.');
    await requireCapPg(tx,actorId,project.id,'task.create');await requireCapPg(tx,actorId,project.id,'proposal.create');
    const rows=await tx.query(`SELECT * FROM task_publication_drafts WHERE project_id=$1 AND plan->'correctionSource'->>'publicationId'=$2
      AND plan->'correctionSource'->>'createdBy'=$3 AND plan->'correctionSource'->>'requestKey'=$4`,[project.id,input.sourcePublicationId,actorId,input.requestKey]);
    const row=rows.rows[0];if(!row)return null;
    const draft:TaskPublicationDraft={projectId:String(row.project_id),proposalId:String(row.proposal_id),revision:Number(row.revision),plan:row.plan as TaskPublicationDraft['plan'],updatedBy:String(row.updated_by),updatedAt:asEpoch(row.updated_at)};
    return {proposalId:draft.proposalId,draft,created:false};
  });
}
