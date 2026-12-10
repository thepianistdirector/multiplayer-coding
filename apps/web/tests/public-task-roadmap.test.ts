import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Project } from '@multiplayer/server';
import { PublicTaskBrief, type SavedTask } from '../components/tanduna/PublicTaskBrief';
import type { TaskPublicationStatusData } from '../components/tanduna/TaskPublicationStatus';

// Same complete saved task as task-publication-recovery.test.ts, so this brief renders every field it normally would.
const fields = {title:'Frozen objective',goal:'The agreed objective',body:'The complete **immutable** instructions',acceptanceCriteria:['The exact acceptance criterion'],repositoryId:'repo-saved',baseSha:'base-commit',allowedPaths:['src/help'],prohibitedPaths:['src/billing'],requiredCommands:['pnpm test:help'],networkPolicy:'none' as const,secretScope:['local-scope-reference'],maxExecutionPermissions:['read_workspace'],expectedArtifactType:'draft_pull_request' as const};
const project={id:'project-1',name:'Project',slug:'project',license:null} as Project;
const modelRequirement={allowed:[{provider:'openai',model:'fixture-model',minEffort:'high'}],note:'Frozen model note'} as SavedTask['modelRequirement'];
const backlog={id:'task-1',title:fields.title,revision:3,status:'BACKLOG',fields,modelRequirement,claim:null,supersession:null} as SavedTask;
// An open, claimed task: the brief only reads `claim` for truthiness, so the exact claim shape is not under test here.
const active={...backlog,id:'task-2',status:'READY',claim:{userId:'user-1',displayName:'Alex',claimedAt:'2026-09-01T00:00:00.000Z'} as unknown as SavedTask['claim']} as SavedTask;
// The fields TaskSupersessionNotice renders; the brief hides the claim path and keeps the download for such a task.
const superseded={...backlog,id:'task-3',supersession:{replacementProposalId:'poll-9',replacementPlanTitle:'Replacement plan',reason:'Plan replaced by vote.',createdBy:'maintainer',createdAt:'2026-09-02T00:00:00.000Z'} as unknown as SavedTask['supersession']} as SavedTask;

/** A genuinely bound publication: published, provider review passed, with the binding ID and hash. */
const bound:TaskPublicationStatusData={state:'PUBLISHED',publicationId:'pub-1',reviewStatus:'PASSED',reviewEvidenceKind:'provider',snapshotHash:'hash',roadmapPosition:2,dependsOnTaskIds:['task-0'],wave:{id:'wave-1',name:'First wave',position:1}};

const ROADMAP_HREF='/projects/project/roadmap';
const PROJECT_HREF='/projects/project';
const SECONDARY='class="td-btn td-btn-ghost td-btn-lg"';

function render(task:SavedTask,publication?:TaskPublicationStatusData|null){
  return renderToStaticMarkup(createElement(PublicTaskBrief,{project,task,publication}));
}
interface Anchor{markup:string;href:string;text:string;index:number}
/** Every anchor with its href and visible text, independent of attribute order. */
function anchors(html:string):Anchor[]{
  return [...html.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].map((m)=>({markup:m[0],href:/href="([^"]*)"/.exec(m[1]!)?.[1]??'',text:m[2]!,index:m.index!}));
}
function roadmapAnchors(html:string){return anchors(html).filter((a)=>a.href===ROADMAP_HREF||a.text==='Roadmap');}
function one(html:string,href:string,text:string):Anchor{
  const found=anchors(html).filter((a)=>a.href===href&&a.text===text);
  expect(found,`${text} -> ${href}`).toHaveLength(1);
  return found[0]!;
}
/** The download and back actions keep their exact targets and classes whatever the roadmap gate decides. */
function expectExistingActions(html:string,task:SavedTask){
  const download=one(html,`/p/project/tasks/${task.id}/brief`,'Download Markdown brief');
  // Copy for my agent leads on an open quest; the download leads once there is nothing to hand over.
  expect(download.markup).toContain(task.supersession||task.status==='DONE'?'class="td-btn td-btn-primary td-btn-lg"':SECONDARY);
  const back=one(html,PROJECT_HREF,'Back to project');
  expect(back.markup).toContain(SECONDARY);
  return {download,back};
}

describe('public task brief roadmap navigation',()=>{
  beforeAll(()=>vi.stubGlobal('React',React));afterAll(()=>vi.unstubAllGlobals());

  it('shows the saved structured instructions and repository observation on the opened brief', () => {
    const requirements = {
      repository: { connectionId: 'saved-connection', baseBranch: 'main', baseSha: 'a'.repeat(40) },
      models: null,
      deliverable: { kind: 'documentation', description: 'Preserve the manual protocol.' },
      verification: { automated: { commands: [], notApplicableReason: 'Manual-only copy change.' }, manual: { steps: ['Check the mobile view.'], evidence: ['Capture the small layout.'], notApplicableReason: null } },
      acceptanceWorkflow: ['Maintainer reviews the recorded mobile evidence.'],
      requiredSkills: [],
    } as unknown as NonNullable<SavedTask['planningRequirements']>;
    const evidence = { repository: { connectionId: 'saved-connection', baseBranch: 'main', baseSha: 'a'.repeat(40), repositoryUrl: 'https://example.test/saved-repository', observedAt: 1788768000000 }, skills: [] } as unknown as NonNullable<SavedTask['planningSourceEvidence']>;
    const html = render({ ...backlog, planningRequirements: requirements, planningSourceEvidence: evidence }, bound);
    for (const text of ['https://example.test/saved-repository', 'This matches the saved baseline.', 'Preserve the manual protocol.', 'Not applicable: Manual-only copy change.', 'Check the mobile view.', 'Capture the small layout.', 'Maintainer reviews the recorded mobile evidence.']) expect(html).toContain(text);
    expect(html).not.toContain('No repository URL saved.');
    expect(render(backlog, bound)).toContain('No repository URL saved.');
  });

  it('adds exactly one Roadmap link between Download and Back for a bound published Backlog task',()=>{
    const html=render(backlog,bound);
    const found=roadmapAnchors(html);
    expect(found).toHaveLength(1);
    const roadmap=found[0]!;
    expect(roadmap.href).toBe(ROADMAP_HREF);
    expect(roadmap.text).toBe('Roadmap');
    expect(roadmap.markup).toContain(SECONDARY);
    const {download,back}=expectExistingActions(html,backlog);
    expect(roadmap.index).toBeGreaterThan(download.index);
    expect(back.index).toBeGreaterThan(roadmap.index);
    // Navigation only: no fragment, query, or plan selector on the roadmap target.
    expect(html).not.toContain(`${ROADMAP_HREF}#`);expect(html).not.toContain(`${ROADMAP_HREF}?`);
    // Existing Backlog behaviour, facts and disclosures survive alongside the new link.
    for(const text of ['Claim this quest','Reviewing this plan','Revision 3','<dt>Roadmap position</dt><dd>2</dd>','1. First wave','task-0','fixture-model','Frozen model note','repo-saved','base-commit','src/help','src/billing','pnpm test:help','Reviewed','Open in the workspace'])expect(html).toContain(text);
  });

  it('renders the saved model and effort with an accessible instruction disclosure',()=>{
    const html=render({...backlog,modelRequirement:{allowed:[{provider:'anthropic',model:'claude-fable-5-1',minEffort:'medium'}],note:'Use the saved brief'}} as SavedTask);
    for(const text of ['Claude Fable 5.1','effort medium or higher','Use the saved brief','<summary>About model instructions</summary>','does not yet verify which model ran'])expect(html).toContain(text);
  });

  it('keeps the same single Roadmap link for an active claimed task and a historically published superseded task',()=>{
    const claimed=render(active,bound);
    expect(roadmapAnchors(claimed)).toHaveLength(1);
    expectExistingActions(claimed,active);
    expect(claimed).toContain('Contributing');expect(claimed).toContain('Open in the workspace</a>.');
    const old=render(superseded,bound);
    expect(roadmapAnchors(old)).toHaveLength(1);
    expectExistingActions(old,superseded);
    // Supersession wording and the replacement-plan link stay as before; the roadmap link promises no older plan.
    for(const text of ['Superseded. Unavailable to claim.','Preserved quest','Replacement plan','/projects/project/roadmap?plans=1','Plan replaced by vote.'])expect(old).toContain(text);
    expect(old).not.toContain('Claim this quest');
  });

  it('omits the Roadmap link when there is no publication or the publication is not published',()=>{
    for(const publication of [null,undefined]){const html=render(backlog,publication);expect(roadmapAnchors(html)).toHaveLength(0);expectExistingActions(html,backlog);}
    // Unpublished and legacy states carry otherwise complete review metadata, so state is the only thing that differs.
    for(const state of ['DRAFT','SUBMITTED','LEGACY_UNREVIEWED'] as const){
      const html=render(backlog,{...bound,state});
      expect(roadmapAnchors(html),state).toHaveLength(0);
      expectExistingActions(html,backlog);
      if(state!=='LEGACY_UNREVIEWED')expect(html).toContain('Claims open after publication.');
    }
  });

  it('says Draft once on an unpublished quest: the header tag, not the status line again',()=>{
    const draft={...bound,state:'DRAFT' as const,reviewStatus:null,reviewEvidenceKind:null};
    const html=render(backlog,draft);
    expect(html).toContain('Claims open after publication.');
    expect(html).not.toContain('<p class="td-row-facts"><span>Draft</span>');
    expect(html.match(/>Draft</g)).toHaveLength(1);
    // A closed draft's header shows the closed state, so the status line keeps the only Draft.
    for(const status of ['DONE','CANCELLED'] as const){
      const closed=render({...backlog,status},draft);
      expect(closed.match(/>Draft</g),status).toHaveLength(1);
      expect(closed,status).toContain('<p class="td-row-facts"><span>Draft</span>');
    }
  });

  it('omits the Roadmap link for a PUBLISHED row whose review evidence, binding ID, hash, or review status is not genuine',()=>{
    const unbound:Array<[string,TaskPublicationStatusData]>=[
      ['fixture evidence',{...bound,reviewEvidenceKind:'fixture'}],
      ['null evidence',{...bound,reviewEvidenceKind:null}],
      ['missing publication ID',{...bound,publicationId:null}],
      ['missing snapshot hash',{...bound,snapshotHash:null}],
      ['review pending',{...bound,reviewStatus:'PENDING'}],
      ['review running',{...bound,reviewStatus:'RUNNING'}],
      ['changes requested',{...bound,reviewStatus:'CHANGES_REQUESTED'}],
      ['review failed',{...bound,reviewStatus:'FAILED'}],
      ['review status null',{...bound,reviewStatus:null}],
    ];
    for(const [label,publication] of unbound){
      const html=render(backlog,publication);
      expect(roadmapAnchors(html),label).toHaveLength(0);
      expectExistingActions(html,backlog);
      // The published claim step still renders: only the roadmap navigation is withheld, not the publication itself.
      expect(html,label).toContain('Claim this quest');
    }
  });

  it('links to the claim box from the header only when the page has one',()=>{
    const jump='href="#quest-claim-title"';
    expect(renderToStaticMarkup(createElement(PublicTaskBrief,{project,task:active,publication:bound,claim:createElement('section',null,'box')}))).toContain(jump);
    expect(render(active,bound)).not.toContain(jump);
  });
});
