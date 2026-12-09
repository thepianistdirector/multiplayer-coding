import { randomUUID } from 'node:crypto';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import { TaskCorrectionForm } from '../../../../../../components/tanduna/TaskCorrectionForm';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { canCreateCorrectedDraft } from '../../../../../../lib/task-publication-eligibility';
import { createCorrectionAction } from './actions';
export default async function CorrectedTaskPlanPage({params,searchParams}:{params:Promise<{projectSlug:string;proposalId:string}>;searchParams:Promise<{request?:string|string[]}>}){
  const {projectSlug,proposalId}=await params,query=await searchParams,actor=await requireActor(),app=await getApp();
  const view=await loadOrNotFound(()=>app.getScopedProposalView(projectSlug,proposalId,actor.id));
  const capabilities=await app.capabilitiesFor(actor.id,view.project);
  if(view.project.visibility!=='PUBLIC'||!capabilities.has('task.create')||!capabilities.has('proposal.create')||!view.publicationId)notFound();
  const publication=await loadOrNotFound(()=>app.getTaskPublication(projectSlug,view.publicationId!,actor.id));
  const backHref=`/p/${projectSlug}/proposals/${proposalId}/tasks`;
  const requestKey=typeof query.request==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(query.request)?query.request:null;
  if(!requestKey)redirect(`/p/${projectSlug}/proposals/${proposalId}/revise?request=${randomUUID()}`);
  const recovered=await app.getTaskPublicationCorrectionDraft(actor.id,projectSlug,{sourcePublicationId:publication.id,requestKey});
  const recordedReview=recovered?.draft.plan.correctionSource?.review??publication.review;
  const eligible=canCreateCorrectedDraft(publication);
  return <><Bar crumbs={[{label:view.project.name,href:`/p/${projectSlug}`},{label:view.proposal.title,href:backHref},{label:'Corrected draft'}]}/><main className="td-content space-y-5"><ContentTitle title="Create a corrected quest plan" sub={view.proposal.title}/>
    {eligible||recovered?<><section className="space-y-3 text-sm"><p>{'summary' in recordedReview?recordedReview.summary:null}</p>
      {(['blocking','advisory'] as const).map(severity=>{const findings='findings' in recordedReview?recordedReview.findings.filter(f=>f.severity===severity):[];return findings.length?<div key={severity}><h2 className="font-medium">{severity==='blocking'?'Required changes':'Suggestions (optional)'}</h2><ul className="list-disc pl-5 space-y-2">{findings.map((f,index)=><li key={index}>{f.taskId?<strong>{publication.request.snapshot.tasks.find(t=>t.taskId===f.taskId)?.fields.title??f.taskId}: </strong>:null}{f.detail}</li>)}</ul></div>:null;})}
      <Link className="underline underline-offset-2" href="/guide/task-review-checklist">Quest review checklist</Link></section>
      <TaskCorrectionForm initial={{...(recovered?{status:'saved' as const,message:'The saved correction draft was recovered. Open it to continue editing.',href:`/p/${projectSlug}/proposals/${recovered.proposalId}/tasks`}:{status:'idle' as const}),title:recovered?.draft.plan.correctionSource?.requestedTitle??`Corrected: ${publication.request.snapshot.approval.title}`.slice(0,200),requestKey,expected:JSON.stringify({requestId:publication.request.requestId,snapshotHash:publication.request.snapshotHash,reviewAttemptId:publication.reviewAttempt?.id??null,review:publication.review})}} action={createCorrectionAction.bind(null,projectSlug,publication.id)} backHref={backHref}/>
    </>:<p>The current review does not request changes. <Link className="underline" href={backHref}>Reload the original plan and its saved status.</Link></p>}
  </main></>;
}
