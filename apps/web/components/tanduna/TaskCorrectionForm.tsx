'use client';
import Link from 'next/link';
import { isFrameworkControlError } from '../../lib/conversation-form';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { correctionFormValues, type TaskCorrectionFormAction, type TaskCorrectionFormState } from '../../lib/task-publication-correction-form';
export function TaskCorrectionForm({initial,action,backHref}:{initial:TaskCorrectionFormState;action:TaskCorrectionFormAction;backHref:string}) {
  const [native,formAction,nativePending]=useActionState(action,initial);
  const [client,setClient]=useState<TaskCorrectionFormState|null>(null),[pending,startTransition]=useTransition();
  const [version,setVersion]=useState(0),busy=useRef(false),notice=useRef<HTMLDivElement>(null);
  const state=client??native;
  useEffect(()=>{if(state.status!=='idle')notice.current?.focus();},[state]);
  return <form key={version} action={formAction} noValidate className="td-form space-y-4" aria-busy={pending||nativePending||undefined} onSubmit={event=>{
    event.preventDefault();if(busy.current)return;busy.current=true;
    const data=new FormData(event.currentTarget);
    startTransition(async()=>{try{setClient(await action(state,data));}catch(error){if(isFrameworkControlError(error))throw error;setClient({...correctionFormValues(data),status:'error',message:'The server response was not confirmed. Your title is retained. Retry this request to recover the same draft if it was created.'});}finally{busy.current=false;setVersion(v=>v+1);}});
  }}>
    <input type="hidden" name="expected" value={state.expected}/><input type="hidden" name="requestKey" value={state.requestKey}/>
    {state.status!=='idle'?<div ref={notice} tabIndex={-1} role={state.status==='saved'?'status':'alert'} className="td-notice outline-none"><p>{state.message}</p>{state.status==='error'?<p className="mt-2"><Link className="underline underline-offset-2" href={backHref} target="_blank">Check the original review (new tab)</Link></p>:null}{state.href?<Link className="td-btn td-btn-primary mt-3" href={state.href}>Open corrected draft</Link>:null}</div>:null}
    {state.status!=='saved'?<><label className="block" htmlFor="correction-title">New poll title<input className="td-input mt-2 w-full" id="correction-title" name="title" disabled={pending||nativePending} maxLength={200} defaultValue={state.title}/></label>
    <p className="text-sm td-muted">Copies retain the quest instructions, model instructions, waves and dependencies. The original submission stays frozen. Creating a draft does not submit it or approve anything.</p>
    <div className="flex flex-wrap gap-2"><button type="submit" className="td-btn td-btn-primary" disabled={pending||nativePending}>{pending||nativePending?'Creating draft…':'Create corrected draft'}</button><Link className="td-btn" href={backHref}>Back to original review</Link></div></>:null}
  </form>;
}
