'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { useRouter } from 'next/navigation';
import { TaskPublicationPanel, type PublicationSubmitInput } from './TaskPublicationPanel';
import type { PublicationActionResponse } from '../../lib/task-publication-web';

export async function requirePublicationResult(result: Promise<PublicationActionResponse>) {
  const response = await result;
  if (!response.ok) throw new Error(response.error);
  return response.publication;
}

/** Expected server errors travel as data; the reviewed panel receives readable client errors. */
export function TaskPublicationWorkspace({ actions, prepareBase, correctionBase, initialTaskEligible = true, ...props }: Omit<ComponentProps<typeof TaskPublicationPanel>, 'actions'> & {
  prepareBase?: string;
  correctionBase?: string | undefined;
  initialTaskEligible?: boolean;
  actions: {
    submit: (input: PublicationSubmitInput) => Promise<PublicationActionResponse>;
    review: (publicationId: string) => Promise<PublicationActionResponse>;
    get: (publicationId: string) => Promise<PublicationActionResponse>;
  };
}) {
  const router = useRouter();
  if (!props.initialPublication && prepareBase) return <section className="space-y-3 text-sm">
    <p>Choose a poll in discussion to prepare its task plan. Name and order waves, assign tasks and dependencies, then save a draft before submitting it for review.</p>
    {props.polls.length ? <ul className="space-y-2">{props.polls.filter(poll => poll.status === 'DISCUSSION').map(poll => <li key={poll.id}><Link className="td-link" href={`${prepareBase}/${poll.id}/tasks${initialTaskEligible ? `?task=${encodeURIComponent(props.initialTaskId)}` : ''}`}>Prepare task plan: {poll.title}</Link></li>)}</ul> : <p>Create a poll in discussion before preparing this task for publication.</p>}
    <p className="td-muted">{initialTaskEligible ? 'An existing saved plan opens as saved; this task is preselected only for a new plan.' : 'Only unclaimed draft tasks can be added. This task cannot currently be selected.'} Submitted names and assignments are frozen.</p>
  </section>;
  return <TaskPublicationPanel {...props} correctionBase={correctionBase ?? prepareBase} onConfirmedReload={() => router.refresh()} actions={{
    submit: (input) => requirePublicationResult(actions.submit(input)),
    review: (id) => requirePublicationResult(actions.review(id)),
    get: (id) => requirePublicationResult(actions.get(id)),
  }} />;
}
