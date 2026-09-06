import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import type { TaskPublication } from '../src/task-publication-types.js';
import type { CreateTaskPublicationCorrectionInput, CorrectionReview } from '../src/task-publication-corrections.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = { title: 'Original task', goal: ' Keep goal\r\n ', body: '## Body\r\n  Bytes remain. ', acceptanceCriteria: [' First ', 'Second\r\nline'], repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: ['vendor/**'], requiredCommands: ['echo fixture'], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request' };
const slug = 'correction-fixture';
describe('ordinary task publication corrections', () => {
  let app: TestApp, projectId: string, publication: TaskPublication, input: CreateTaskPublicationCorrectionInput;
  beforeEach(async () => {
    const adapters = defaultAdapters();
    adapters.taskPublicationReview = { mode: 'responses', async review(request) { return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'CHANGES_REQUESTED', startedAt: 1, summary: 'Synthetic findings, no provider called.', limitations: ['Fixture only'], findings: [{ taskId: request.snapshot.tasks[0]!.taskId, category: 'acceptance', severity: 'blocking', detail: 'Add a measurable acceptance result.' }, { taskId: null, category: 'clarity', severity: 'advisory', detail: 'Consider a shorter title.' }], evidence: { kind: 'fixture', responseId: 'local', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } }; } };
    app = await createTestApp({ adapters });
    for (const id of ['owner','member']) await app.createSeedUser({ id, email: `${id}@correction.test`, username: `correction_${id}`, displayName: id, password: 'password123' });
    const project = await app.createSeedProject('owner',{ name: 'LOCAL correction fixture', slug, tagline: 'Local fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
    projectId=project.id; await app.joinCommunity('member',projectId);
    const tasks = [await app.createTask('owner',projectId,fields),await app.createTask('owner',projectId,{ ...fields,title:'Second task' }),await app.createTask('owner',projectId,{ ...fields,title:'Unassigned task' })];
    await app.setTaskModelRequirement('owner',tasks[0]!.id,{ allowed: [{ provider:'fixture',model:'test-model',minEffort:'low' }],note:' Keep this exact model note\r\n ' });
    const poll = await app.createProposal('owner',projectId,'Original poll','Human poll prose\r\n  Exact.', { options: [ {key:'build',label:'Build it',explanation:'The reviewed alternative.',estimatedTokens:null,risks:[]},{key:'wait',label:'Wait',explanation:'An alternative for context.',estimatedTokens:null,risks:[]} ] });
    publication=await app.submitTaskPublication('owner',projectId,{proposalId:poll.id,optionKey:'build',taskIds:tasks.map(t=>t.id),waves:[{id:'wave-original',name:'First wave',taskIds:[tasks[0]!.id,tasks[1]!.id]}],dependencies:[{taskId:tasks[1]!.id,dependsOnTaskIds:[tasks[0]!.id]}]});
    publication=await app.reviewTaskPublication('owner',publication.id);
    input={sourcePublicationId:publication.id,expected:{requestId:publication.request.requestId,snapshotHash:publication.request.snapshotHash,reviewAttemptId:publication.reviewAttempt?.id??null,review:publication.review as CorrectionReview},requestKey:'browser-operation-one',title:'Corrected poll'};
  });
  const copy = () => app.createTaskPublicationCorrectionDraft('owner',slug,input);
  async function counts() {
    if(app instanceof MultiplayerApp) return [app.db.proposals.length,app.db.tasks.length,app.db.taskPublicationDrafts.length];
    const r=await ownerTestPool()!.query('SELECT (SELECT count(*)::int FROM proposals) p,(SELECT count(*)::int FROM tasks) t,(SELECT count(*)::int FROM task_publication_drafts) d');return [r.rows[0].p,r.rows[0].t,r.rows[0].d];
  }
  it('copies V2 bytes, options, model, wave order and dependencies into new draft records and preserves the old review',async()=>{
    const before=structuredClone(publication), result=await copy(), origin=result.draft.plan.correctionSource!;
    expect(result.created).toBe(true); expect(origin.review).toEqual(publication.review);
    const snapshot=publication.request.snapshot;
    for(const [i,mapping] of origin.taskIds.entries()) {
      const t=(await app.getScopedTask(slug,mapping.draftId,'owner')).task;
      expect(t.fields).toEqual(snapshot.tasks[i]!.fields);expect(t.modelRequirement).toEqual(snapshot.tasks[i]!.modelRequirement);
      expect(t.revisionId).not.toBe(snapshot.tasks[i]!.revisionId);expect(t.revision).toBe(1);expect(t.claim).toBeNull();
      const view=await app.getScopedTaskView(slug,t.id,'owner');expect(view.task.publication?.state).toBe('DRAFT');
    }
    expect(result.draft.plan.waves).toEqual([{id:origin.waveIds[0]!.draftId,name:'First wave',taskIds:origin.taskIds.slice(0,2).map(row=>row.draftId)}]);
    expect(result.draft.plan.unassignedTaskIds).toEqual([origin.taskIds[2]!.draftId]);
    expect(result.draft.plan.dependencies[1]).toEqual({taskId:origin.taskIds[1]!.draftId,dependsOnTaskIds:[origin.taskIds[0]!.draftId]});
    const poll=await app.getScopedProposalView(slug,result.proposalId,'owner');expect(poll.proposal.body).toBe('Human poll prose\r\n  Exact.');expect(poll.proposal.status).toBe('DISCUSSION');expect(poll.proposal.advisory).toBeNull();expect(poll.proposal.voteOpenedAt).toBeNull();expect(poll.options.map(o=>[o.key,o.label,o.explanation])).toEqual([['build','Build it','The reviewed alternative.'],['wait','Wait','An alternative for context.']]);
    expect(await app.getTaskPublication(slug,publication.id,'owner')).toEqual(before);
    expect(await app.getTaskPublicationDraft(slug,result.proposalId,'owner')).toEqual(result.draft);
  });
  it('recovers a saved operation by key after full reload without resending or guessing its original title',async()=>{
    const lookup={sourcePublicationId:publication.id,requestKey:input.requestKey};
    expect(await app.getTaskPublicationCorrectionDraft('owner',slug,lookup)).toBeNull();
    const result=await copy(),before=await counts();await app.reviewTaskPublication('owner',publication.id);
    const recovered=await app.getTaskPublicationCorrectionDraft('owner',slug,lookup);expect(recovered).toEqual({...result,created:false});expect(recovered!.draft.plan.correctionSource!.requestedTitle).toBe(input.title);expect(await counts()).toEqual(before);
    expect(await app.getTaskPublicationCorrectionDraft('owner',slug,{...lookup,requestKey:'unknown'})).toBeNull();await expect(app.getTaskPublicationCorrectionDraft('member',slug,lookup)).rejects.toMatchObject({code:'FORBIDDEN'});
  });
  it('copies V1 tasks as ordered unassigned draft tasks without invented waves',async()=>{
    const t=await app.createTask('owner',projectId,fields),p=await app.createProposal('owner',projectId,'V1','V1 prose');
    const source=await app.submitTaskPublication('owner',projectId,{proposalId:p.id,optionKey:'yes',taskIds:[t.id]});const reviewed=await app.reviewTaskPublication('owner',source.id);
    const result=await app.createTaskPublicationCorrectionDraft('owner',slug,{...input,sourcePublicationId:reviewed.id,expected:{requestId:reviewed.request.requestId,snapshotHash:reviewed.request.snapshotHash,reviewAttemptId:reviewed.reviewAttempt?.id??null,review:reviewed.review as CorrectionReview}});
    expect(result.draft.plan.waves).toEqual([]);expect(result.draft.plan.unassignedTaskIds).toEqual([result.draft.plan.correctionSource!.taskIds[0]!.draftId]);
  });
  it('recovers sequential, concurrent and lost-response retries as the same draft without duplicate records',async()=>{
    const before=await counts();const [a,b]=await Promise.all([copy(),copy()]);expect(a.proposalId).toBe(b.proposalId);expect([a.created,b.created].sort()).toEqual([false,true]);
    expect((await copy()).proposalId).toBe(a.proposalId);expect(await counts()).toEqual([before[0]!+1,before[1]!+3,before[2]!+1]);
    await expect(app.createTaskPublicationCorrectionDraft('owner',slug,{...input,title:'Different title'})).rejects.toMatchObject({code:'CONFLICT'});
  });
  it('rejects stale review, snapshot, attempt, invalid input and insufficient current capability without creating records',async()=>{
    const before=await counts();
    for(const expected of [{...input.expected,snapshotHash:'stale'},{...input.expected,reviewAttemptId:'stale'},{...input.expected,review:{...input.expected.review,summary:'Changed'}}]) await expect(app.createTaskPublicationCorrectionDraft('owner',slug,{...input,expected})).rejects.toMatchObject({code:'CONFLICT'});
    await expect(app.createTaskPublicationCorrectionDraft('owner',slug,{...input,title:' '})).rejects.toMatchObject({code:'INVALID_INPUT'});
    await expect(app.createTaskPublicationCorrectionDraft('member',slug,input)).rejects.toMatchObject({code:'FORBIDDEN'});expect(await counts()).toEqual(before);
  });
  it('retains origin through draft edits and submission while refusing client provenance replacement',async()=>{
    const result=await copy(),origin=result.draft.plan.correctionSource!;
    const saved=await app.saveTaskPublicationDraft('owner',projectId,{proposalId:result.proposalId,expectedRevision:1,plan:{...result.draft.plan,waves:result.draft.plan.waves.map(w=>({...w,name:'Corrected first wave'})),correctionSource:{...origin,requestKey:'fake'}} as never});
    expect(saved.plan.correctionSource).toEqual(origin);
    const task=(await app.getScopedTask(slug,origin.taskIds[0]!.draftId,'owner')).task;
    await app.updateTask('owner',task.id,{...task.fields,acceptanceCriteria:['Measurable corrected result']},task.revision);
    const submitted=await app.submitTaskPublicationDraft('owner',projectId,{proposalId:result.proposalId,expectedDraftRevision:saved.revision});expect(submitted.review.status).toBe('PENDING');
    expect((await app.getTaskPublicationDraft(slug,result.proposalId,'owner'))!.plan.correctionSource).toEqual(origin);
    expect((await copy()).draft.revision).toBe(saved.revision);expect(await app.getTaskPublication(slug,publication.id,'owner')).toEqual(publication);
  });
  it('retains original findings on retry after a later source review and still checks current capability',async()=>{
    const result=await copy();await app.reviewTaskPublication('owner',publication.id);
    expect((await copy()).draft.plan.correctionSource!.review).toEqual(input.expected.review);
    await expect(app.createTaskPublicationCorrectionDraft('owner',slug,{...input,requestKey:'another-operation'})).rejects.toMatchObject({code:'CONFLICT'});
    if(app instanceof MultiplayerApp) app.db.projectMembers.find(m=>m.projectId===projectId&&m.userId==='owner')!.role='MEMBER';
    else await ownerTestPool()!.query("UPDATE project_members SET role='MEMBER' WHERE project_id=$1 AND user_id='owner'",[projectId]);
    await expect(copy()).rejects.toMatchObject({code:'FORBIDDEN'});expect(result.draft.plan.correctionSource!.review).toEqual(input.expected.review);
  });
  it.skipIf(process.env.TEST_PG==='1')('stages file persistence before exposing copies, recovers failed writes, and survives restart',async()=>{
    const local=app as MultiplayerApp,before=await counts();let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});let entered!:()=>void;const began=new Promise<void>(resolve=>{entered=resolve;});
    registerTaskPublicationPersistence(local,async()=>{entered();await wait;throw new Error('Fixture disk failure');});
    const pending=copy();await began;expect(await counts()).toEqual(before);release();await expect(pending).rejects.toThrow('Fixture disk failure');expect(await counts()).toEqual(before);
    const dir=await mkdtemp(path.join(tmpdir(),'correction-durable-'));try{const file=path.join(dir,'app.json');registerTaskPublicationPersistence(local,(snapshot,commit)=>persistDatabase(snapshot,file,commit));const result=await copy();const restored=new MultiplayerApp(await loadDatabase(file),local.adapters);expect((await restored.createTaskPublicationCorrectionDraft('owner',slug,input)).proposalId).toBe(result.proposalId);expect((await restored.getTaskPublication(slug,publication.id,'owner'))).toEqual(publication);}finally{await rm(dir,{recursive:true,force:true});}
  });
  it.skipIf(process.env.TEST_PG!=='1')('rolls back the entire copy when the final draft insert fails',async()=>{
    const pool=ownerTestPool()!,before=await counts();await pool.query("CREATE FUNCTION fixture_reject_correction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.plan ? 'correctionSource' THEN RAISE EXCEPTION 'Fixture draft insert failure'; END IF; RETURN NEW; END $$");await pool.query('CREATE TRIGGER fixture_reject_correction BEFORE INSERT ON task_publication_drafts FOR EACH ROW EXECUTE FUNCTION fixture_reject_correction()');
    try{await expect(copy()).rejects.toThrow('Fixture draft insert failure');expect(await counts()).toEqual(before);}finally{await pool.query('DROP TRIGGER fixture_reject_correction ON task_publication_drafts');await pool.query('DROP FUNCTION fixture_reject_correction()');}
    expect((await copy()).created).toBe(true);
  });
});
