import { waveDates } from './wave-dates.js';
import { canonicalize, DomainError, hashTaskRevision } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Proposal, ProposalOption, Task } from './models.js';
import { createId, now } from './ids.js';
import type { TaskPublicationReviewState } from './task-publication-review.js';
import type { TaskPublication, TaskPublicationDraft } from './task-publication-types.js';
import { publicationStore, requireCurrentPublicationSnapshot, requirePublicationReviewBinding } from './task-publications.js';
import { taskPublicationPersistence, withTaskPublicationWrite } from './task-publication-file-persistence.js';

export type CorrectionReview = TaskPublicationReviewState & { status: 'CHANGES_REQUESTED' };
export interface CreateTaskPublicationCorrectionInput {
  sourcePublicationId: string;
  expected: { requestId: string; snapshotHash: string; reviewAttemptId: string | null; review: CorrectionReview };
  requestKey: string;
  title: string;
}
/** Server-owned provenance. Never accepted from a draft-save client. Review evidence is stored once. */
export interface TaskPublicationCorrectionSource {
  publicationId: string;
  proposalId: string;
  requestId: string;
  snapshotHash: string;
  reviewAttemptId: string | null;
  review: CorrectionReview;
  createdBy: string;
  requestKey: string;
  requestedTitle: string;
  createdAt: number;
  taskIds: { sourceId: string; draftId: string }[];
  waveIds: { sourceId: string; draftId: string }[];
}
export interface TaskPublicationCorrectionResult { proposalId: string; draft: TaskPublicationDraft; created: boolean }
const conflict = (): never => { throw new DomainError('CONFLICT', 'The source review changed. Reload the review before creating a corrected draft.'); };
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max && !value.includes('\0');
export function parseTaskPublicationCorrectionInput(value: unknown): CreateTaskPublicationCorrectionInput {
  if (!value || typeof value !== 'object') throw new DomainError('INVALID_INPUT', 'Invalid correction request');
  const input = value as CreateTaskPublicationCorrectionInput;
  if (!text(input.sourcePublicationId,160) || !text(input.requestKey,128) || !text(input.title,200) || !input.title.trim() ||
    !input.expected || !text(input.expected.requestId,160) || !text(input.expected.snapshotHash,160) ||
    !(input.expected.reviewAttemptId === null || text(input.expected.reviewAttemptId,160)) || input.expected.review?.status !== 'CHANGES_REQUESTED') {
    throw new DomainError('INVALID_INPUT', 'Provide a title of 1–200 characters and the saved changes-requested review.');
  }
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > 262144) throw new DomainError('INVALID_INPUT', 'The correction request is too large.');
  return structuredClone(input);
}
export function requireCorrectionSource(publication: TaskPublication, input: CreateTaskPublicationCorrectionInput): void {
  if (publication.id !== input.sourcePublicationId || !['SUBMITTED', 'WITHDRAWN'].includes(publication.status) || publication.review.status !== 'CHANGES_REQUESTED' ||
      publication.request.requestId !== input.expected.requestId || publication.request.snapshotHash !== input.expected.snapshotHash ||
      (publication.reviewAttempt?.id ?? null) !== input.expected.reviewAttemptId || canonicalize(publication.review) !== canonicalize(input.expected.review)) conflict();
  requirePublicationReviewBinding(publication, publication.review);
}
export function correctionRetry(drafts: readonly TaskPublicationDraft[], actorId: string, input: CreateTaskPublicationCorrectionInput): TaskPublicationCorrectionResult | null {
  const draft = drafts.find(row => row.plan.correctionSource?.publicationId === input.sourcePublicationId && row.plan.correctionSource.createdBy === actorId && row.plan.correctionSource.requestKey === input.requestKey);
  if (!draft) return null;
  const origin = draft.plan.correctionSource!;
  if (origin.requestedTitle !== input.title || origin.requestId !== input.expected.requestId || origin.snapshotHash !== input.expected.snapshotHash ||
      origin.reviewAttemptId !== input.expected.reviewAttemptId || canonicalize(origin.review) !== canonicalize(input.expected.review)) {
    throw new DomainError('CONFLICT', 'This correction request already created a draft with different inputs. Open the saved draft or start a new correction.');
  }
  return { proposalId: draft.proposalId, draft: structuredClone(draft), created: false };
}

/** Copies immutable selected-option content; other poll alternatives are context, not reviewed claims. */
export async function prepareCorrection(publication: TaskPublication, poll: Proposal, options: readonly ProposalOption[], actorId: string, input: CreateTaskPublicationCorrectionInput) {
  requireCorrectionSource(publication, input);
  const snapshot = publication.request.snapshot;
  if (!snapshot.tasks.length || snapshot.tasks.length > 1000 || (snapshot.schemaVersion !== 1 && snapshot.waves.length > 32) || options.length > 100) throw new DomainError('INVALID_INPUT', 'This plan exceeds the correction editor limits.');
  let envelope: { proposalBody: string; selectedOption: ProposalOption; pollPolicy: Proposal['pollPolicy']; reviewStage: string };
  try { envelope = JSON.parse(snapshot.approval.body) as typeof envelope; }
  catch { throw new DomainError('INVALID_STATE', 'The original poll context cannot be copied.'); }
  if (envelope.reviewStage !== 'BEFORE_POLL_VOTING_AND_APPROVAL' || typeof envelope.proposalBody !== 'string' || envelope.selectedOption?.key !== publication.optionKey ||
      envelope.selectedOption.proposalId !== poll.id || !envelope.pollPolicy || options.length < 2 || !options.some(option => option.key === publication.optionKey)) {
    throw new DomainError('INVALID_STATE', 'The original poll context cannot be copied.');
  }
  const createdAt = now(), proposalId = createId('prp');
  const taskIds = snapshot.tasks.map(task => ({ sourceId: task.taskId, draftId: createId('tsk') }));
  const waveIds = snapshot.schemaVersion !== 1 ? snapshot.waves.map(wave => ({ sourceId: wave.id, draftId: createId('wave') })) : [];
  const id = (sourceId: string) => {
    const mapped = taskIds.find(row => row.sourceId === sourceId)?.draftId;
    if (!mapped) throw new DomainError('INVALID_STATE', 'The frozen plan has an unknown dependency.');
    return mapped;
  };
  const tasks: Task[] = await Promise.all(snapshot.tasks.map(async task => {
    const fields = structuredClone(task.fields) as Task['fields'];
    return { id: id(task.taskId), projectId: publication.projectId, title: fields.title, fields,
      status: 'READY', revision: 1, revisionId: createId('rev'), revisionHash: await hashTaskRevision(fields),
      claim: null, planningRequirements: snapshot.schemaVersion === 3 ? structuredClone((task as import('./task-publication-review.js').TaskPublicationSnapshotV3['tasks'][number]).planningRequirements) : null,
      planningSourceEvidence: snapshot.schemaVersion === 3 ? structuredClone((task as import('./task-publication-review.js').TaskPublicationSnapshotV3['tasks'][number]).planningSourceEvidence) : null, modelRequirement: structuredClone(task.modelRequirement) as Task['modelRequirement'], supersession: null, createdAt };
  }));
  const proposal: Proposal = { id: proposalId, projectId: publication.projectId, authorUserId: actorId, title: input.title,
    body: envelope.proposalBody, status: 'DISCUSSION', revision: 1, pollMode: 'SNAPSHOT_WEIGHTED', pollPolicy: structuredClone(envelope.pollPolicy),
    advisory: null, voteOpenedAt: null, voteSnapshot: [], approvedOptionKey: null, createdAt };
  const copiedOptions = [...options].sort((a,b) => a.sortOrder-b.sortOrder).map(option => ({ ...structuredClone(option.key === publication.optionKey ? envelope.selectedOption : option), id: createId('opt'), proposalId }));
  const origin: TaskPublicationCorrectionSource = { publicationId: publication.id, proposalId: publication.proposalId,
    requestId: input.expected.requestId, snapshotHash: input.expected.snapshotHash, reviewAttemptId: input.expected.reviewAttemptId,
    review: structuredClone(input.expected.review), createdBy: actorId, requestKey: input.requestKey, requestedTitle: input.title, createdAt, taskIds, waveIds };
  const draft: TaskPublicationDraft = { projectId: publication.projectId, proposalId, revision: 1, updatedBy: actorId, updatedAt: createdAt,
    plan: { optionKey: publication.optionKey,
      waves: snapshot.schemaVersion !== 1 ? snapshot.waves.map(wave => ({ id: waveIds.find(row => row.sourceId === wave.id)!.draftId, name: wave.name, ...waveDates(wave),
        taskIds: snapshot.tasks.filter(task => 'waveId' in task && task.waveId === wave.id).map(task => id(task.taskId)) })) : [],
      unassignedTaskIds: snapshot.tasks.filter(task => !('waveId' in task) || task.waveId === null).map(task => id(task.taskId)),
      dependencies: snapshot.tasks.map(task => ({ taskId: id(task.taskId), dependsOnTaskIds: task.dependsOnTaskIds.map(id) })), correctionSource: origin } };
  if (Buffer.byteLength(JSON.stringify(origin),'utf8') > 524288) throw new DomainError('INVALID_INPUT','The correction origin is too large.');
  return { proposal, options: copiedOptions, tasks, draft };
}

export async function createTaskPublicationCorrectionDraft(app: MultiplayerApp, actorId: string, slug: string, supplied: CreateTaskPublicationCorrectionInput): Promise<TaskPublicationCorrectionResult> {
  const input = parseTaskPublicationCorrectionInput(supplied);
  const project = await app.getProjectBySlug(slug, actorId);
  if (project.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE', 'Corrections are available for public project plans.');
  const authorize = async () => { await app.requireCap(actorId,project,'task.create'); await app.requireCap(actorId,project,'proposal.create'); };
  await authorize();
  return withTaskPublicationWrite(app, async () => {
    await authorize();
    const store = publicationStore(app.db);
    const prior = correctionRetry(store.taskPublicationDrafts.filter(row => row.projectId === project.id), actorId,input);
    if (prior) return prior;
    const source = store.taskPublications.find(row => row.id === input.sourcePublicationId && row.projectId === project.id);
    if (!source) throw new DomainError('NOT_FOUND','Task publication not found');
    const poll = app.db.proposals.find(row => row.id === source.proposalId && row.projectId === project.id);
    if (!poll) throw new DomainError('NOT_FOUND','Poll not found');
    requireCurrentPublicationSnapshot(source,poll,app.db.proposalOptions,app.db.tasks);
    const records = await prepareCorrection(source,poll,app.db.proposalOptions.filter(row => row.proposalId === poll.id),actorId,input);
    await authorize();
    requireCorrectionSource(source,input);
    requireCurrentPublicationSnapshot(source,poll,app.db.proposalOptions,app.db.tasks);
    const entries = records.tasks.map(task => ({ taskId: task.id, projectId: project.id, state: 'DRAFT' as const, publicationId: null }));
    const staged = { ...app.db, proposals: [...app.db.proposals,records.proposal], proposalOptions: [...app.db.proposalOptions,...records.options], tasks: [...app.db.tasks,...records.tasks],
      taskPublicationDrafts: [...store.taskPublicationDrafts,records.draft], taskPublicationEntries: [...store.taskPublicationEntries,...entries] };
    await taskPublicationPersistence(app)(staged,() => {
      app.db.proposals.push(records.proposal); app.db.proposalOptions.push(...records.options); app.db.tasks.push(...records.tasks);
      store.taskPublicationDrafts.push(records.draft); store.taskPublicationEntries.push(...entries);
    });
    return { proposalId: records.proposal.id, draft: structuredClone(records.draft), created: true };
  });
}

export interface TaskPublicationCorrectionLookup { sourcePublicationId: string; requestKey: string }
export function parseTaskPublicationCorrectionLookup(input: TaskPublicationCorrectionLookup): TaskPublicationCorrectionLookup {
  if (!input || !text(input.sourcePublicationId,160) || !text(input.requestKey,128)) throw new DomainError('INVALID_INPUT','Invalid correction lookup');
  return {sourcePublicationId:input.sourcePublicationId,requestKey:input.requestKey};
}
/** Read-only recovery after a page reload, including a lost response to the original create. */
export async function getTaskPublicationCorrectionDraft(app: MultiplayerApp, actorId: string, slug: string, supplied: TaskPublicationCorrectionLookup): Promise<TaskPublicationCorrectionResult | null> {
  const input=parseTaskPublicationCorrectionLookup(supplied),project=await app.getProjectBySlug(slug,actorId);
  if(project.visibility!=='PUBLIC')throw new DomainError('INVALID_STATE','Corrections are available for public project plans.');
  await app.requireCap(actorId,project,'task.create');await app.requireCap(actorId,project,'proposal.create');
  const draft=publicationStore(app.db).taskPublicationDrafts.find(row=>row.projectId===project.id&&row.plan.correctionSource?.publicationId===input.sourcePublicationId&&row.plan.correctionSource.createdBy===actorId&&row.plan.correctionSource.requestKey===input.requestKey);
  return draft?{proposalId:draft.proposalId,draft:structuredClone(draft),created:false}:null;
}
