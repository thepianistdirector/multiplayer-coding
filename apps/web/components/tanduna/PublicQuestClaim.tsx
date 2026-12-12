'use client';

import Link from 'next/link';
import { createContext, useActionState, useContext, useEffect, useMemo, useRef } from 'react';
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

/** The ticket's stamp and handoff instructions are also stale after an unsuccessful write. */
export const ClaimRecovery = createContext<((message: string) => void) | null>(null);

export function useClaimAction(action: TaskFormAction, releasing: boolean) {
  const report = useContext(ClaimRecovery);
  const guarded = useMemo(() => guardFormAction<TaskActionState>(action, () => ({
    status: 'error',
    message: releasing ? 'The server did not confirm the release.' : 'The server did not confirm the claim.',
  })), [action, releasing]);
  const [result, submit] = useActionState(guarded, { status: 'idle' });
  const error = result.status === 'error' ? result.message : null;
  useEffect(() => {
    if (error) report?.(error);
  }, [report, error]);
  return { submit, error: report ? null : error };
}

export function ClaimProblem({ message, slug, taskId }: { message: string; slug: string; taskId: string }) {
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { alert.current?.focus(); }, []);
  // A plain link reads the canonical page without replaying the action or an old confirmation.
  return (
    <div className="grid gap-3">
      <p ref={alert} role="alert" tabIndex={-1} className="td-notice text-sm" data-tone="accent">{message}</p>
      <a href={`/projects/${slug}/quests/${taskId}`} className="td-btn td-btn-primary td-btn-lg">Check quest status</a>
    </div>
  );
}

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
  const releasing = state.kind === 'claimed';
  const { submit, error } = useClaimAction(releasing ? releaseAction : action, releasing);
  if (error) return <ClaimProblem message={error} slug={slug} taskId={taskId} />;

  return (
    <section className="min-w-0" aria-labelledby="quest-claim-title">
      {/* The stamp above says where the quest stands; the heading is for screen readers. */}
      <h2 id="quest-claim-title" className="sr-only">Who’s on it</h2>
      {justReleased && state.kind !== 'claimed' ? (
        <p role="status" className="td-notice mb-3 text-sm" data-tone="success">
          Released. The quest is back on the board.
        </p>
      ) : null}
      <ClaimBody state={state} slug={slug} taskId={taskId} submit={submit} />
    </section>
  );
}

function ClaimBody({
  state,
  slug,
  taskId,
  submit,
}: {
  state: PublicQuestClaimState;
  slug: string;
  taskId: string;
  submit: (form: FormData) => void;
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
          {state.canRelease ? <ReleaseForm slug={slug} taskId={taskId} submit={submit} /> : null}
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
      return <ClaimForm join={state.kind === 'join'} slug={slug} taskId={taskId} submit={submit} />;
  }
}

function ReleaseForm({ slug, taskId, submit }: { slug: string; taskId: string; submit: (form: FormData) => void }) {
  return (
    <form action={submit} className="mt-3 grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <SubmitButton className="td-btn td-btn-sm justify-self-start" pendingLabel="Releasing">
        Release this quest
      </SubmitButton>
      <p className="td-more !mt-0 text-[12px]">Stopping? Give it back so someone else can take it.</p>
    </form>
  );
}

function ClaimForm({ join, slug, taskId, submit }: { join: boolean; slug: string; taskId: string; submit: (form: FormData) => void }) {
  return (
    <form action={submit} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      {join ? <input type="hidden" name="join" value="1" /> : null}
      <p className="td-more !mt-0">Nobody has claimed it yet.</p>
      <SubmitButton className="td-btn td-btn-primary td-btn-lg" pendingLabel="Claiming">
        {join ? 'Join the project and claim' : 'Claim this quest'}
      </SubmitButton>
      <p className="td-more !mt-0 text-[12px]">Yours for 48 hours, or as long as your pull request is open.{join ? ' Joining is free.' : ''}</p>
    </form>
  );
}
