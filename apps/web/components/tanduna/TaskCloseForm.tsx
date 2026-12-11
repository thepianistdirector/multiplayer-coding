'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import { CLOSE_REASON_MAX, type CloseQuestAction, type CloseQuestState } from '../../lib/task-close-form';
import { SubmitButton } from './SubmitButton';

type ResponseState = CloseQuestState & { responseNumber: number };

export function TaskCloseForm({
  action,
  slug,
  taskId,
  expected,
}: {
  action: CloseQuestAction;
  slug: string;
  taskId: string;
  expected: { revisionId: string; revisionHash: string; status: string; modelRequirement: string };
}) {
  const guarded = useMemo(
    () =>
      guardFormAction(action, (): CloseQuestState => ({
        status: 'uncertain',
        message: 'The server did not confirm the close. Your reason is kept. Check the quest in another tab before retrying.',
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
  const [reason, setReason] = useState('');
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== 'idle') alert.current?.focus();
  }, [state]);
  const taskPath = `/projects/${slug}/quests/${taskId}`;
  return (
    <form key={state.responseNumber} action={formAction} noValidate className="td-form mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      {Object.entries(expected).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {state.status !== 'idle' ? (
        <div ref={alert} tabIndex={-1} role="alert" className="td-notice outline-none" data-tone="danger">
          <p>{state.message}</p>
        </div>
      ) : null}
      <fieldset disabled={pending} className="td-fieldset !gap-5">
        <legend className="sr-only">Close quest</legend>
        <div className="grid gap-2">
          <label htmlFor="close-reason" className="td-label">Why it closes</label>
          <p id="close-reason-hint" className="td-hint !mt-0">
            Contributors will see your reason here. Mention any pull request that replaces this work.
          </p>
          <textarea
            id="close-reason"
            name="reason"
            rows={3}
            required
            maxLength={CLOSE_REASON_MAX}
            value={reason}
            className="td-input w-full"
            aria-describedby="close-reason-hint"
            aria-invalid={state.status !== 'idle' && !reason.trim() ? true : undefined}
            onChange={(event) => setReason(event.currentTarget.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton className="td-btn td-btn-danger" pendingLabel="Closing quest…">
            Close quest
          </SubmitButton>
          <Link href={taskPath} className="td-btn td-btn-ghost">Keep it open</Link>
        </div>
      </fieldset>
    </form>
  );
}
