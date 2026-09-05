'use client';

import { useActionState, useEffect, useMemo, useRef } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import { FOLLOW_FAILURE, type ProjectFollowAction, type ProjectFollowState } from '../../lib/project-follow';

export function ProjectFollow({ action, slug, following }: {
  action: ProjectFollowAction;
  slug: string;
  following: boolean;
}) {
  const guarded = useMemo(() => {
    // Carry the last confirmed state through transport failures, including after a successful save.
    return async (previous: ProjectFollowState, formData: FormData) =>
      guardFormAction(action, () => ({ ...previous, following, status: 'error' as const, message: FOLLOW_FAILURE }))({ ...previous, following }, formData);
  }, [action, following]);
  const [state, formAction, pending] = useActionState(guarded, { status: 'idle', following });
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (state.status === 'error') errorRef.current?.focus(); }, [state]);

  return (
    <form action={formAction} className="grid min-w-0 gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="intent" value={following ? 'unfollow' : 'follow'} />
      <button
        type="submit"
        className="td-btn td-btn-ghost td-btn-lg"
        disabled={pending}
        aria-pressed={following}
        aria-label={following ? 'Unfollow project' : 'Follow project'}
      >
        {pending ? 'Saving…' : following ? 'Following · Unfollow' : 'Follow project'}
      </button>
      {state.status === 'error' ? (
        <p ref={errorRef} tabIndex={-1} role="alert" className="td-notice max-w-xs outline-none" data-tone="danger">
          {state.message}{' '}
          <a href={`/projects/${slug}`} target="_blank" rel="noreferrer">Check saved project</a>
        </p>
      ) : null}
      <span role="status" className="sr-only">
        {state.status === 'saved' ? state.following ? 'Project followed.' : 'Project unfollowed.' : ''}
      </span>
    </form>
  );
}
