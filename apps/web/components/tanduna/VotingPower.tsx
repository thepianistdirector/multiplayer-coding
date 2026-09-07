import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PollWeightPolicy, ProjectRole } from '@multiplayer/domain';
import type { PollPhase } from './PollOptions';
import type { PollStandingState, PollVoterEntryDisplay } from './PollPolicy';
import { roleLabel } from './labels';

type Part = { key: 'base' | 'role' | 'tenure' | 'contribution'; label: string; value: number; note?: string | undefined };

/**
 * The voter's weight split into the parts the policy names. Frozen entries give
 * exact parts; before voting opens, the role part is projected from the saved
 * policy and the tenure part is left as "when voting opens".
 */
function partsFor(input: {
  entry: PollVoterEntryDisplay | null;
  policy: PollWeightPolicy;
  role: string | null;
  equal: boolean;
}): Part[] {
  const { entry, policy, role, equal } = input;
  const base: Part = { key: 'base', label: 'Base', value: 1 };
  if (equal) return [base];
  if (entry) {
    return [
      base,
      { key: 'role', label: roleLabel(entry.role), value: entry.roleWeight },
      { key: 'tenure', label: 'Time on project', value: entry.tenureWeight },
      { key: 'contribution', label: 'Accepted work', value: 0, note: 'not counted yet' },
    ];
  }
  const roleWeight = role ? Math.min(policy.roleWeightCap, policy.roleWeights[role as ProjectRole] ?? 0) : 0;
  const tenureActive = policy.tenureWeightPerUnit > 0 && policy.tenureWeightCap > 0;
  return [
    base,
    { key: 'role', label: role ? roleLabel(role) : 'Role', value: roleWeight },
    { key: 'tenure', label: 'Time on project', value: 0, note: tenureActive ? 'set when voting opens' : undefined },
    { key: 'contribution', label: 'Accepted work', value: 0, note: 'not counted yet' },
  ];
}

/**
 * Standing at the ballot: one line with what the viewer's ballot counts (or why
 * there is none), the saved ballot when one exists, and the next action. The
 * exact parts, the frozen-versus-provisional distinction and the cap sit in a
 * native "Weight" disclosure under the line. Anonymous and non-member states
 * keep the same shape with a clear next action instead of a number.
 */
export function VotingPower({
  standing,
  phase,
  policy,
  slug,
  viewerBallotLabel,
  equalBallots,
  legacyEqual = false,
  cap,
}: {
  standing: PollStandingState;
  phase: PollPhase;
  policy: PollWeightPolicy;
  slug: string;
  viewerBallotLabel: string | null;
  equalBallots: boolean;
  legacyEqual?: boolean;
  cap: number;
}) {
  let number: number | null = null;
  let parts: Part[] = [];
  let line: ReactNode;
  let action: ReactNode = null;
  let capped = false;

  switch (standing.kind) {
    case 'anonymous':
      line = phase === 'closed' ? 'Voting has closed.' : phase === 'open' ? 'Sign in to vote.' : 'Sign in to vote when this poll opens.';
      if (phase !== 'closed') {
        action = (
          <Link href="/auth/sign-in" className="td-btn td-btn-sm">
            Sign in
          </Link>
        );
      }
      break;
    case 'not-member':
      line =
        phase === 'open' && !legacyEqual
          ? 'Only members on the frozen roster vote in this poll. Join for the next one.'
          : phase === 'closed'
            ? 'Voting has closed.'
            : 'Join the project to vote. Membership is free.';
      if (phase !== 'closed') {
        action = (
          <Link href={`/projects/${slug}`} className="td-btn td-btn-sm">
            Join
          </Link>
        );
      }
      break;
    case 'role-excluded':
      line = `${roleLabel(standing.role)}s read and discuss; they do not vote here.`;
      break;
    case 'eligible-when-opens':
      parts = partsFor({ entry: null, policy, role: standing.role, equal: equalBallots });
      line = equalBallots
        ? 'Provisional rule: one ballot per eligible member. Eligibility is fixed when voting opens.'
        : 'Provisional rules. Your ballot weight is fixed when voting opens; role, tenure and the ballot cap apply then.';
      break;
    case 'not-in-roster':
      line = 'You joined after the roster froze. Polls that open from now on include you.';
      break;
    case 'can-vote': {
      parts = partsFor({ entry: standing.entry, policy, role: standing.entry?.role ?? null, equal: standing.equalBallots });
      const sum = parts.reduce((total, part) => total + part.value, 0);
      capped = sum > standing.weight;
      number = standing.weight;
      line = viewerBallotLabel ? (
        <>
          Your ballot: <b>{viewerBallotLabel}</b>. Pick another option to replace it.
        </>
      ) : (
        'Choose an option and cast your ballot.'
      );
      break;
    }
    case 'closed':
      line = viewerBallotLabel ? (
        <>
          You voted <b>{viewerBallotLabel}</b>.
        </>
      ) : (
        'Voting has closed.'
      );
      break;
  }

  // A frozen roster entry gives exact parts; before voting opens the parts are projected.
  const frozen = standing.kind === 'can-vote' && standing.entry !== null;
  const showWeight = parts.length > 1;

  return (
    <div className="td-standing" data-state={standing.kind}>
      <p className="td-standing-line">
        {number !== null ? (
          <b>
            <span className="sr-only">Your ballot counts {number}.</span>
            <span aria-hidden="true">{equalBallots ? `Counts ${number}` : `Weight ${number}`}</span>
          </b>
        ) : null}
        <span>{line}</span>
      </p>
      {action ? <div className="td-form-actions">{action}</div> : null}
      {showWeight ? (
        <details className="td-details">
          <summary>
            Weight
            <span className="td-details-note">{frozen ? 'frozen' : standing.kind === 'eligible-when-opens' ? 'provisional' : null}</span>
          </summary>
          <ul className="td-power-parts border-t border-[var(--border-subtle)]">
            {parts.map((part) => (
              <li key={part.key} data-part={part.key} data-zero={part.value === 0 ? 'true' : undefined}>
                <span className="td-power-part-dot" aria-hidden="true" />
                <span className="td-power-part-label">{part.label}</span>
                <span className="td-power-part-value">
                  {part.value > 0 ? `+${part.value}` : part.note ?? '+0'}
                </span>
              </li>
            ))}
            {capped || standing.kind === 'eligible-when-opens' ? (
              <li data-part="cap">
                <span className="td-power-part-dot" aria-hidden="true" />
                <span className="td-power-part-label">Ballot cap</span>
                <span className="td-power-part-value">{cap}</span>
              </li>
            ) : null}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
