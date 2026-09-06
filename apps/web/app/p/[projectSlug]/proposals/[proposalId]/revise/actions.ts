'use server';
import { revalidatePath } from 'next/cache';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { correctionFormValues, saveCorrectionForm, type TaskCorrectionFormState } from '../../../../../../lib/task-publication-correction-form';
export async function createCorrectionAction(slug:string,sourcePublicationId:string,_previous:TaskCorrectionFormState,data:FormData):Promise<TaskCorrectionFormState>{
  const actor=await requireActor(),app=await getApp();
  try{return await saveCorrectionForm(sourcePublicationId,slug,data,async input=>{
    const result=await app.createTaskPublicationCorrectionDraft(actor.id,slug,input);
    await saveApp(app);
    const draft=await app.getTaskPublicationDraft(slug,result.proposalId,actor.id);
    if(!draft||draft.plan.correctionSource?.requestKey!==input.requestKey)throw new Error('Draft readback not confirmed');
    revalidatePath(`/p/${slug}/proposals`);revalidatePath(`/p/${slug}/tasks`);revalidatePath(`/p/${slug}/proposals/${result.proposalId}/tasks`);
    return {...result,draft};
  });}catch(error){return {...correctionFormValues(data),status:'error',message:isDomainError(error)?error.message:'The saved draft was not confirmed. Your title is retained. Retry this same request to recover it.'};}
}
