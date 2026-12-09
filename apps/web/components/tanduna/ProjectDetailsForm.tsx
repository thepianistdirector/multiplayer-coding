'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectIdentitySnapshot } from '@multiplayer/server';
import { guardFormAction } from '../../lib/conversation-form';
import type { ProjectDetailsAction, ProjectDetailsState } from '../../lib/project-details-form';
import { SubmitButton } from './SubmitButton';

type ResponseState = ProjectDetailsState & { responseNumber: number };

/** Name and tagline form. The rendered snapshot travels unchanged in `expected`; the server owns every limit. */
export function ProjectDetailsForm({
  action,
  slug,
  initial,
  expected,
}: {
  action: ProjectDetailsAction;
  slug: string;
  initial: ProjectIdentitySnapshot;
  expected: string;
}) {
  const [values, setValues] = useState(initial);
  const guarded = useMemo(
    () =>
      guardFormAction(action, (_error, data): ProjectDetailsState => ({
        status: 'uncertain',
        message: 'The server did not confirm the save. Your entries are kept. Reload the page to see what is saved before retrying.',
        values: { name: String(data.get('name') ?? ''), tagline: String(data.get('tagline') ?? '') },
      })),
    [action],
  );
  const recoverable = useMemo(
    () =>
      async (previous: ResponseState, data: FormData): Promise<ResponseState> => ({
        ...(await guarded(previous, data)),
        responseNumber: previous.responseNumber + 1,
      }),
    [guarded],
  );
  const [state, formAction, pending] = useActionState<ResponseState, FormData>(recoverable, { status: 'idle', responseNumber: 0 });
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== 'idle') {
      setValues(state.values);
      alert.current?.focus();
    }
  }, [state]);
  return (
    <form action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="expected" value={expected} />
      {state.status !== 'idle' ? (
        <div ref={alert} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p>{state.message}</p>
        </div>
      ) : null}
      <fieldset disabled={pending} className="td-fieldset !gap-5">
        <legend className="sr-only">Name and tagline</legend>
        <div className="grid gap-2">
          <label htmlFor="details-name" className="td-label">Name</label>
          <input id="details-name" name="name" className="td-input" required value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
        </div>
        <div className="grid gap-2">
          <label htmlFor="details-tagline" className="td-label">Tagline</label>
          <p id="details-tagline-hint" className="td-hint !mt-0">One line, shown in Explore, on the quest board and under the project name.</p>
          <input id="details-tagline" name="tagline" className="td-input" required aria-describedby="details-tagline-hint" value={values.tagline} onChange={(event) => setValues({ ...values, tagline: event.target.value })} />
        </div>
        <p className="td-hint !mt-0">The address (/projects/{slug}) stays the same.</p>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
          <Link className="td-btn td-btn-ghost" href={`/p/${slug}`}>Cancel</Link>
        </div>
      </fieldset>
    </form>
  );
}
