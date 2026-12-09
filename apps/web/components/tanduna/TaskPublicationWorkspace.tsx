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
    withdraw?: (publicationId: string, reason: string) => Promise<PublicationActionResponse>;
  };
}) {
  const router = useRouter();
  if (!props.initialPublication && prepareBase) return <section className="space-y-3 text-sm">
    <p>Plans publish through a poll. Pick the poll in discussion this quest answers.</p>
    {props.polls.length ? <ul className="space-y-2">{props.polls.filter(poll => poll.status === 'DISCUSSION').map(poll => <li key={poll.id}><Link className="td-link" href={`${prepareBase}/${poll.id}/tasks${initialTaskEligible ? `?quest=${encodeURIComponent(props.initialTaskId)}` : ''}`}>Prepare quest plan: {poll.title}</Link></li>)}</ul> : <p><Link className="td-link" href={`${prepareBase}/new`}>Create a poll</Link> to publish this quest.</p>}
    {initialTaskEligible ? null : <p className="td-muted">Only unclaimed draft quests can be added.</p>}
  </section>;
  return <TaskPublicationPanel {...props} correctionBase={correctionBase ?? prepareBase} onConfirmedReload={() => router.refresh()} actions={{
    submit: (input) => requirePublicationResult(actions.submit(input)),
    review: (id) => requirePublicationResult(actions.review(id)),
    get: (id) => requirePublicationResult(actions.get(id)),
    ...(actions.withdraw ? { withdraw: (id: string, reason: string) => requirePublicationResult(actions.withdraw!(id, reason)) } : {}),
  }} />;
}
