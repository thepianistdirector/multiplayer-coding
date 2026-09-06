import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import type { TaskPublication, Project } from '@multiplayer/server';
import { reloadPublication, type PublicationView } from '../components/tanduna/TaskPublicationPanel';
import { TaskPublicationPlan } from '../components/tanduna/TaskPublicationPlan';
import { PublicTaskBrief, type SavedTask } from '../components/tanduna/PublicTaskBrief';
import { filterSavedTasks, readTaskFilters } from '../lib/task-filters';

const fields = {title:'Frozen objective',goal:'The agreed objective',body:'The complete **immutable** instructions',acceptanceCriteria:['The exact acceptance criterion'],repositoryId:'repo-saved',baseSha:'base-commit',allowedPaths:['src/help'],prohibitedPaths:['src/billing'],requiredCommands:['pnpm test:help'],networkPolicy:'none' as const,secretScope:['local-scope-reference'],maxExecutionPermissions:['read_workspace'],expectedArtifactType:'draft_pull_request' as const};
const summary = {state:'SUBMITTED' as const,publicationId:'pub-1',reviewStatus:'PENDING' as const,reviewEvidenceKind:null,snapshotHash:'hash',roadmapPosition:1,dependsOnTaskIds:[]};
const publication={id:'pub-1',projectId:'project-1',proposalId:'poll-1',optionKey:'build',status:'SUBMITTED',request:{requestId:'req-1',snapshotHash:'hash',snapshot:{schemaVersion:1,projectId:'project-1',approval:{proposalId:'poll-1',proposalRevision:1,optionKey:'build',title:'Build',body:'Approved plan'},tasks:[{taskId:'task-1',revision:3,revisionId:'rev-3',fields,modelRequirement:{allowed:[{provider:'openai',model:'fixture-model',minEffort:'high'}],note:'Frozen model note'},dependsOnTaskIds:[]},{taskId:'task-2',revision:1,revisionId:'rev-1',fields:{...fields,title:'Second frozen task'},modelRequirement:null,dependsOnTaskIds:['task-1']}]}},review:{requestId:'req-1',snapshotHash:'hash',scope:'TEXTUAL_PREPUBLICATION_REVIEW',status:'PENDING',reason:'disabled'}} as TaskPublication;

describe('ordinary publication UI recovery',()=>{
 beforeAll(()=>vi.stubGlobal('React',React));afterAll(()=>vi.unstubAllGlobals());
 it('refreshes parent only after confirmed readback and never on rejected or mismatched reads',async()=>{
  const refresh=vi.fn();const view=publication as PublicationView;
  const get=vi.fn(async()=>view);await reloadPublication(view,get,refresh);expect(refresh).toHaveBeenCalledOnce();
  refresh.mockClear();await expect(reloadPublication(view,async()=>{throw Error('read unavailable');},refresh)).rejects.toThrow('read unavailable');expect(refresh).not.toHaveBeenCalled();
  await expect(reloadPublication(view,async()=>({...view,request:{...view.request,snapshotHash:'other'}}),refresh)).rejects.toThrow('could not be confirmed');expect(refresh).not.toHaveBeenCalled();
 });
 it('excludes draft and submitted rows from available-to-claim while preserving legacy and published rows',()=>{
  const rows=['DRAFT','SUBMITTED','LEGACY_UNREVIEWED','PUBLISHED'].map((state)=>({id:state,title:state,status:'BACKLOG',claim:null,publication:{...summary,state:state as typeof summary.state}}));
  expect(filterSavedTasks(rows,readTaskFilters({available:'1'})).map(t=>t.id)).toEqual(['LEGACY_UNREVIEWED','PUBLISHED']);
  expect(filterSavedTasks(rows,readTaskFilters({}))).toHaveLength(4);
 });
 it('describes unpublished Backlog briefs without inviting a claim',()=>{
  const project={id:'project-1',name:'Project',slug:'project',license:null} as Project;
  const task={id:'task-1',title:fields.title,revision:1,status:'BACKLOG',fields,modelRequirement:null} as SavedTask;
  for(const state of ['DRAFT','SUBMITTED'] as const){const html=renderToStaticMarkup(createElement(PublicTaskBrief,{project,task,publication:{...summary,state}}));expect(html).toContain('Claims open after publication.');
   // The unpublished brief keeps its notice and workspace link but never invites the impossible claim.
   expect(html).not.toContain('Claim this task');expect(html).not.toMatch(/to claim it\./);expect(html).toContain('to follow publication.');}
  const legacy=renderToStaticMarkup(createElement(PublicTaskBrief,{project,task,publication:{...summary,state:'LEGACY_UNREVIEWED'}}));expect(legacy).not.toContain('Claims open after publication.');
  // A published or legacy Backlog task still shows the claim step, so the gate is publication-aware, not removed.
  expect(legacy).toContain('Claim this task');
  const published=renderToStaticMarkup(createElement(PublicTaskBrief,{project,task,publication:{...summary,state:'PUBLISHED'}}));expect(published).toContain('Claim this task');
 });
 it('shows saved dependencies and roadmap order in the public task facts without inventing a wave',()=>{
  const project={id:'project-1',name:'Project',slug:'project'} as Project;
  const task={id:'task-2',title:fields.title,revision:1,status:'READY',fields,modelRequirement:null} as SavedTask;
  const html=renderToStaticMarkup(createElement(PublicTaskBrief,{project,task,publication:{...summary,state:'PUBLISHED',roadmapPosition:2,dependsOnTaskIds:['task-1']}}));
  const facts=html.slice(html.indexOf('<dt>Task ID</dt>'),html.indexOf('<dt>Model instructions</dt>'));
  expect(facts).toContain('<dt>Roadmap position</dt><dd>2</dd>');
  expect(facts).toContain('<dt>Prerequisites</dt><dd><ul');
  expect(facts).toContain('task-1');
  expect(facts).not.toContain('Not configured');
  expect(facts).toContain('<dt>Wave</dt><dd data-empty="true">None</dd>');
 });
 it('renders every immutable task instruction and dependency for voters without edit, claim, or unpublished-task links',()=>{
  const html=renderToStaticMarkup(createElement(TaskPublicationPlan,{publication,optionLabel:'Build this plan'}));
  for(const text of ['Build this plan','Frozen objective','Second frozen task','The agreed objective','immutable','The exact acceptance criterion','Depends on: Frozen objective','repo-saved','base-commit','src/help','src/billing','pnpm test:help','local-scope-reference','read_workspace','draft pull request','Frozen revision 3','fixture-model','Frozen model note','hash'])expect(html).toContain(text);
  expect(html).not.toContain('href=');expect(html).not.toContain('<button');expect(html).not.toContain('<form');expect(html).not.toContain('Reviewed by Tanduna');
 });
});
