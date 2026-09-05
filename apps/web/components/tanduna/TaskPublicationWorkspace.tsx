'use client';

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
export function TaskPublicationWorkspace({ actions, ...props }: Omit<ComponentProps<typeof TaskPublicationPanel>, 'actions'> & {
  actions: {
    submit: (input: PublicationSubmitInput) => Promise<PublicationActionResponse>;
    review: (publicationId: string) => Promise<PublicationActionResponse>;
    get: (publicationId: string) => Promise<PublicationActionResponse>;
  };
}) {
  const router = useRouter();
  return <TaskPublicationPanel {...props} onConfirmedReload={() => router.refresh()} actions={{
    submit: (input) => requirePublicationResult(actions.submit(input)),
    review: (id) => requirePublicationResult(actions.review(id)),
    get: (id) => requirePublicationResult(actions.get(id)),
  }} />;
}
