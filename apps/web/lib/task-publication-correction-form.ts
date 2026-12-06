import type { CreateTaskPublicationCorrectionInput, TaskPublicationCorrectionResult } from '@multiplayer/server';
export interface TaskCorrectionFormState { status: 'idle' | 'error' | 'saved'; title: string; requestKey: string; expected: string; message?: string; href?: string }
export type TaskCorrectionFormAction = (previous: TaskCorrectionFormState, data: FormData) => Promise<TaskCorrectionFormState>;
export function correctionFormValues(data: FormData): TaskCorrectionFormState {
  const text = (key: string) => typeof data.get(key) === 'string' ? String(data.get(key)) : '';
  return { status: 'idle', title: text('title'), requestKey: text('requestKey'), expected: text('expected') };
}
export async function saveCorrectionForm(sourcePublicationId: string, slug: string, data: FormData, create: (input: CreateTaskPublicationCorrectionInput) => Promise<TaskPublicationCorrectionResult>): Promise<TaskCorrectionFormState> {
  const values = correctionFormValues(data);
  if (!values.title.trim() || values.title.length > 200) return { ...values,status:'error',message:'Enter a poll title of 1–200 characters.' };
  let expected: CreateTaskPublicationCorrectionInput['expected'];
  try { expected=JSON.parse(values.expected) as typeof expected; } catch { return {...values,status:'error',message:'Reload the original review before creating a corrected draft.'}; }
  const result=await create({sourcePublicationId,expected,requestKey:values.requestKey,title:values.title});
  return {...values,status:'saved',href:`/p/${slug}/proposals/${result.proposalId}/tasks`,message:result.created?'Draft copies created. Edit their instructions, then save and submit the new plan.':'The saved correction draft was recovered. Open it to continue editing.'};
}
