'use client';

import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import type { ProjectCategoryAction, ProjectCategoryState } from '../../lib/project-category-form';
import { SubmitButton } from './SubmitButton';

/** Category form. The saved value travels JSON-encoded in `expected`, so form submission cannot rewrite its line breaks. */
export function ProjectCategoryForm({ action, slug, saved }: { action: ProjectCategoryAction; slug: string; saved: string }) {
  const [value, setValue] = useState(saved);
  const guarded = useMemo(
    () =>
      guardFormAction(action, (_error, data): ProjectCategoryState => ({
        status: 'uncertain',
        message: 'The server did not confirm the save. Your entry is kept. Reload the page to see what is saved before retrying.',
        value: String(data.get('category') ?? ''),
      })),
    [action],
  );
  const [state, formAction, pending] = useActionState<ProjectCategoryState, FormData>(guarded, { status: 'idle' });
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== 'idle') {
      setValue(state.value);
      alert.current?.focus();
    }
  }, [state]);
  return (
    <form action={formAction} noValidate className="td-form mt-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="expected" value={JSON.stringify(saved)} />
      {state.status !== 'idle' ? (
        <div ref={alert} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p>{state.message}</p>
        </div>
      ) : null}
      <fieldset disabled={pending} className="td-fieldset !gap-5">
        <legend className="sr-only">Category</legend>
        <div className="grid gap-2">
          {/* The section heading above names this field on screen. */}
          <label htmlFor="details-category" className="sr-only">Category</label>
          <p id="details-category-hint" className="td-hint !mt-0">
            One short word or two, used to filter the project list and the quest board: games, science, developer tools.
          </p>
          <input id="details-category" name="category" className="td-input" required aria-describedby="details-category-hint" value={value} onChange={(event) => setValue(event.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingLabel="Saving…">Save category</SubmitButton>
        </div>
      </fieldset>
    </form>
  );
}
