'use client';

import Link from 'next/link';
import { createContext, useActionState, useContext, useEffect, useMemo, useRef } from 'react';
import { guardFormAction } from '../../lib/conversation-form';
import type { TaskActionState, TaskFormAction } from '../../lib/task-form';
import { SubmitButton } from './SubmitButton';

export type ClaimCredit = 'linked' | 'missing' | 'unknown' | 'unverified';

type Attribution = { name: string; profile?: string | null; mine: boolean; since: string; note: string | null };

/** What the public quest page can say about its claim, decided on the server from saved state. */
export type PublicQuestClaimState =
  | ({ kind: 'claimed'; ends?: string | null; credit: ClaimCredit | null; justClaimed: boolean; canRelease: boolean } & Attribution)
  | ({ kind: 'history' } & Attribution)
  | { kind: 'waiting' }
  | { kind: 'unavailable' }
  | { kind: 'sign-in'; href: string; repositoryMatched: boolean }
  | { kind: 'join' | 'claim'; credit: ClaimCredit }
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
  if (state.kind === 'history') {
    return (
      <details className="td-claim-history">
        <summary>Claim history · {state.since}</summary>
        <p className="td-more"><Claimant attribution={state} /> claimed this quest.</p>
        {state.note ? <p className="td-more whitespace-pre-wrap"><b>Original claim note</b> · {state.note}</p> : null}
      </details>
    );
  }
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

function CreditHint({ credit, slug }: { credit: ClaimCredit | 'visitor'; slug: string }) {
  const settings = '/me/settings#github-account-title';
  return (
    <p className="td-more !mt-0">
      {credit === 'unverified' ? (
        <>We couldn’t confirm the repository. <Link className="td-link" href={`/projects/${slug}/members`}>Ask a maintainer</Link> where to submit.</>
      ) : credit === 'missing' ? (
        <><Link className="td-link" href={settings} prefetch={false}>Link GitHub</Link> before you open your PR so Tanduna can verify the author.</>
      ) : credit === 'unknown' ? (
        <>We couldn’t check your GitHub link. <Link className="td-link" href={settings} prefetch={false}>Check your profile</Link> before opening a PR.</>
      ) : credit === 'visitor' ? (
        'You’ll need to link the GitHub account you use for the pull request.'
      ) : (
        'Open your PR with your linked GitHub account.'
      )}
    </p>
  );
}

function Claimant({ attribution }: { attribution: Attribution }) {
  const who = <b>{attribution.mine ? 'You' : attribution.name}</b>;
  return attribution.profile ? <Link href={attribution.profile} className="td-link">{who}</Link> : who;
}

function ClaimBody({
  state,
  slug,
  taskId,
  submit,
}: {
  state: Exclude<PublicQuestClaimState, { kind: 'history' }>;
  slug: string;
  taskId: string;
  submit: (form: FormData) => void;
}) {
  switch (state.kind) {
    case 'claimed': {
      return (
        <>
          {state.justClaimed ? (
            <p role="status" className="td-notice mb-3 text-sm" data-tone="success">
              Claimed. Copy the brief and hand it to your agent.
            </p>
          ) : null}
          <p className="td-more !mt-0">
            <Claimant attribution={state} /> · claimed {state.since}
          </p>
          {state.note ? <p className="td-more"><b>Claim note</b> · {state.note}</p> : null}
          {state.ends ? <p className="td-more text-[12px]">{state.ends}</p> : null}
          {state.mine && state.credit && state.credit !== 'linked' ? (
            <div className="mt-3"><CreditHint credit={state.credit} slug={slug} /></div>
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
          <CreditHint credit={state.repositoryMatched ? 'visitor' : 'unverified'} slug={slug} />
          <Link href={state.href} className="td-btn td-btn-primary td-btn-lg">
            Sign in to claim it
          </Link>
        </div>
      );
    case 'no-role':
      return <p className="td-more !mt-0">Nobody yet. Your role in this project cannot claim quests.</p>;
    case 'join':
    case 'claim':
      return <ClaimForm join={state.kind === 'join'} credit={state.credit} slug={slug} taskId={taskId} submit={submit} />;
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

function ClaimForm({ join, credit, slug, taskId, submit }: { join: boolean; credit: ClaimCredit; slug: string; taskId: string; submit: (form: FormData) => void }) {
  return (
    <form action={submit} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      {join ? <input type="hidden" name="join" value="1" /> : null}
      <CreditHint credit={credit} slug={slug} />
      <SubmitButton className="td-btn td-btn-primary td-btn-lg" pendingLabel="Claiming">
        {join ? 'Join the project and claim' : 'Claim this quest'}
      </SubmitButton>
      <p className="td-more !mt-0 text-[12px]">Yours for 48 hours.{credit !== 'unverified' ? ' A matching open PR keeps the claim.' : ''}{join ? ' Joining is free.' : ''}</p>
    </form>
  );
}
