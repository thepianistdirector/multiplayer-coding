'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import type { TaskActionState, TaskFormAction } from '../../lib/task-form';
import { SubmitButton } from './SubmitButton';

/** What the public quest page can say about its claim, decided on the server from saved state. */
export type PublicQuestClaimState =
  | { kind: 'claimed'; name: string; profile?: string | null; mine: boolean; since: string; ends?: string | null; note: string | null; needsGitHub: boolean; justClaimed: boolean; canRelease: boolean }
  | { kind: 'waiting' }
  | { kind: 'unavailable' }
  | { kind: 'sign-in'; href: string }
  | { kind: 'join' }
  | { kind: 'claim' }
  | { kind: 'no-role' };

export function PublicQuestClaim({
  state,
  slug,
  taskId,
  action,
  releaseAction,
  justReleased = false,
}: {
  state: PublicQuestClaimState;
  slug: string;
  taskId: string;
  action: TaskFormAction;
  releaseAction: TaskFormAction;
  justReleased?: boolean;
}) {
  return (
    <section className="min-w-0" aria-labelledby="quest-claim-title">
      {/* The stamp above says where the quest stands; the heading is for screen readers. */}
      <h2 id="quest-claim-title" className="sr-only">Who’s on it</h2>
      {justReleased && state.kind !== 'claimed' ? (
        <p role="status" className="td-notice mb-3 text-sm" data-tone="success">
          Released. The quest is back on the board.
        </p>
      ) : null}
      <ClaimBody state={state} slug={slug} taskId={taskId} action={action} releaseAction={releaseAction} />
    </section>
  );
}

function ClaimBody({
  state,
  slug,
  taskId,
  action,
  releaseAction,
}: {
  state: PublicQuestClaimState;
  slug: string;
  taskId: string;
  action: TaskFormAction;
  releaseAction: TaskFormAction;
}) {
  switch (state.kind) {
    case 'claimed': {
      const who = <b>{state.mine ? 'You' : state.name}</b>;
      return (
        <>
          {state.justClaimed ? (
            <p role="status" className="td-notice mb-3 text-sm" data-tone="success">
              Claimed. Copy the brief and hand it to your agent.
            </p>
          ) : null}
          <p className="td-more !mt-0">
            {state.profile ? <Link href={state.profile} className="td-link">{who}</Link> : who} · {state.note ?? `since ${state.since}`}
          </p>
          {state.ends ? <p className="td-more text-[12px]">{state.ends}</p> : null}
          {state.needsGitHub ? (
            <p className="td-notice mt-3 text-sm" data-tone="warning">
              Link your GitHub account before you open the pull request: the Gauntlet bounces one whose author is not you.{' '}
              <Link href="/me/settings" className="td-link">
                Link GitHub
              </Link>
            </p>
          ) : null}
          {state.canRelease ? <ReleaseForm slug={slug} taskId={taskId} action={releaseAction} /> : null}
        </>
      );
    }
    case 'waiting':
      return <p className="td-more !mt-0">Nobody yet. It opens once its prerequisites are done.</p>;
    case 'unavailable':
      return <p className="td-more !mt-0">Nobody yet. Claiming could not be checked right now; reload the page to try again.</p>;
    case 'sign-in':
      return (
        <div className="grid gap-2">
          <p className="td-more !mt-0">Nobody has claimed it yet.</p>
          <Link href={state.href} className="td-btn td-btn-primary td-btn-lg">
            Sign in to claim it
          </Link>
        </div>
      );
    case 'no-role':
      return <p className="td-more !mt-0">Nobody yet. Your role in this project cannot claim quests.</p>;
    case 'join':
    case 'claim':
      return <ClaimForm join={state.kind === 'join'} slug={slug} taskId={taskId} action={action} />;
  }
}

type ClientState = TaskActionState & { responseNumber: number };

function useGuardedAction(action: TaskFormAction, unconfirmed: string) {
  const guarded = useMemo(() => guardFormAction<TaskActionState>(action, () => ({ status: 'error', message: unconfirmed })), [action, unconfirmed]);
  const [state, formAction] = useActionState<ClientState, FormData>(
    async (previous, formData) => ({ ...(await guarded(previous, formData)), responseNumber: previous.responseNumber + 1 }),
    { status: 'idle', responseNumber: 0 },
  );
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.status === 'error') errorRef.current?.focus();
  }, [state]);
  const error =
    state.status === 'error' ? (
      <p ref={errorRef} tabIndex={-1} role="alert" className="td-notice text-sm outline-none" data-tone="danger">
        {state.message}
      </p>
    ) : null;
  return { formAction, error };
}

function ReleaseForm({ slug, taskId, action }: { slug: string; taskId: string; action: TaskFormAction }) {
  const { formAction, error } = useGuardedAction(action, 'The server did not confirm the release. Reload the page to see whether it was saved.');
  return (
    <form action={formAction} className="mt-3 grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      {error}
      <SubmitButton className="td-btn td-btn-sm justify-self-start" pendingLabel="Releasing">
        Release this quest
      </SubmitButton>
      <p className="td-more !mt-0 text-[12px]">Stopping? Give it back so someone else can take it.</p>
    </form>
  );
}

function ClaimForm({ join, slug, taskId, action }: { join: boolean; slug: string; taskId: string; action: TaskFormAction }) {
  const { formAction, error } = useGuardedAction(action, 'The server did not confirm the claim. Reload the page to see whether it was saved.');
  return (
    <form action={formAction} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      {join ? <input type="hidden" name="join" value="1" /> : null}
      {error}
      <p className="td-more !mt-0">Nobody has claimed it yet.</p>
      <SubmitButton className="td-btn td-btn-primary td-btn-lg" pendingLabel="Claiming">
        {join ? 'Join the project and claim' : 'Claim this quest'}
      </SubmitButton>
      <p className="td-more !mt-0 text-[12px]">Yours for 48 hours, or as long as your pull request is open.{join ? ' Joining is free.' : ''}</p>
    </form>
  );
}
