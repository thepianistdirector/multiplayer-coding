import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PollWeightPolicy } from '@multiplayer/domain';
import { POLICY_ROLES, humanRole, isEqualWeightPolicy } from '../../lib/poll-form';

/**
 * One frozen roster entry as the presenters read it: identity for the name
 * lookup, the role at freeze and the recorded weight parts. Complete backend
 * entries are structurally compatible; a display projection carries only these.
 */
export interface PollVoterEntryDisplay {
  userId: string;
  role: string;
  roleWeight: number;
  tenureWeight: number;
  totalWeight: number;
}

/** One roster row as printed, in its final order, with the name resolved (null when no longer a member). */
export interface PollRosterRowDisplay extends PollVoterEntryDisplay {
  name: string | null;
}

/**
 * Roster display built on the server: rows already in the order the roster
 * prints them and the "frozen at" moment already formatted. A client-rendered
 * roster uses this as is, so no sort or date formatting runs in the browser.
 */
export interface PollRosterDisplay {
  frozenAt: string | null;
  rows: PollRosterRowDisplay[];
}

/**
 * The roster order the weighting section has always used: heaviest first, then
 * by resolved name (user id when no name is known) with the default collation.
 * Exported so the server can compute the order once and hand it to the client.
 */
export function sortPollRoster<T extends PollVoterEntryDisplay>(
  snapshot: readonly T[],
  names: ReadonlyMap<string, string>,
): T[] {
  return [...snapshot].sort(
    (a, b) =>
      b.totalWeight - a.totalWeight ||
      (names.get(a.userId) ?? a.userId).localeCompare(names.get(b.userId) ?? b.userId),
  );
}

/** Rows with names resolved, from an already ordered snapshot. */
export function pollRosterRows(
  ordered: readonly PollVoterEntryDisplay[],
  names: ReadonlyMap<string, string>,
): PollRosterRowDisplay[] {
  return ordered.map((entry) => ({
    userId: entry.userId,
    role: entry.role,
    roleWeight: entry.roleWeight,
    tenureWeight: entry.tenureWeight,
    totalWeight: entry.totalWeight,
    name: names.get(entry.userId) ?? null,
  }));
}
import type { PollPhase } from './PollOptions';
import { Tag } from './Tag';
import { plural, roleLabel, type Tone } from './labels';

const MOMENT = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

/** Server-rendered instants are shown in UTC, like `formatDate`, so output does not depend on the host clock. */
export function formatMoment(ms: number): string {
  return `${MOMENT.format(new Date(ms))} UTC`;
}

/** Short header tag naming how ballots count in this poll. The weighting section spells it out. */
export function pollWeightTag(input: { legacyNoRoster: boolean; equal: boolean }): { tone: Tone; text: string } {
  if (input.legacyNoRoster) return { tone: 'muted', text: 'Legacy: 1 per ballot' };
  if (input.equal) return { tone: 'neutral', text: 'Equal weights' };
  return { tone: 'info', text: 'Weighted ballots' };
}

/**
 * The saved policy as it is applied: what every ballot starts at, what roles and
 * time on the project add, what confirmed contributions add, and the cap. The
 * shape mirrors the domain policy so nothing is inferred beyond the saved values.
 */
export type PolicyRule = { label: string; value: string; note?: string };

/** What a published contribution rule means, read from the saved policy. */
export function contributionRule(policy: PollWeightPolicy): { active: boolean; value: string; note: string } {
  const perUnit = Number(policy.contributionWeightPerUnit);
  const cap = Number(policy.contributionWeightCap);
  if (perUnit > 0 && cap > 0) {
    return {
      active: true,
      value: `+${perUnit} per accepted contribution, up to +${cap}`,
      note: 'only work a maintainer accepted counts',
    };
  }
  return {
    active: false,
    value: 'Not counted yet',
    note: 'no accepted-work input exists yet',
  };
}

/**
 * The saved policy as rows, in the order a voter reads them: base, roles, time,
 * confirmed contributions, pledges, cap. `humanRole` is the same wording the
 * proposal form uses, so the rule reads the same before and after saving.
 */
export function policyRules(policy: PollWeightPolicy): PolicyRule[] {
  const roles = POLICY_ROLES.filter((role) => (policy.roleWeights[role] ?? 0) > 0);
  const roleRule: PolicyRule =
    roles.length === 0 || policy.roleWeightCap === 0
      ? { label: 'Roles', value: 'No addition' }
      : {
          label: 'Roles',
          value: roles
            .map((role) => `+${Math.min(policy.roleWeightCap, policy.roleWeights[role] ?? 0)} ${humanRole(role)}`)
            .join(', '),
          note: `a role adds at most ${policy.roleWeightCap}`,
        };
  const tenureRule: PolicyRule =
    policy.tenureWeightPerUnit > 0 && policy.tenureWeightCap > 0
      ? {
          label: 'Time on project',
          value: `+${policy.tenureWeightPerUnit} per ${policy.tenureUnitDays === 1 ? 'day' : `${policy.tenureUnitDays} days`}`,
          note: `up to +${policy.tenureWeightCap}`,
        }
      : { label: 'Time on project', value: 'No addition' };
  const contribution = contributionRule(policy);
  return [
    { label: 'Every ballot', value: '1', note: 'base weight for each eligible member' },
    roleRule,
    tenureRule,
    { label: 'Accepted work', value: contribution.value },
    { label: 'Pledged capacity', value: 'Never counted' },
    { label: 'Ballot cap', value: String(policy.totalWeightCap) },
  ];
}

/** The rules as a compact table. Used on the poll page and in the landing's product preview. */
export function PolicyRulesTable({ policy, compact = false }: { policy: PollWeightPolicy; compact?: boolean }) {
  const contribution = contributionRule(policy);
  return (
    <dl className="td-rules">
      {policyRules(policy).map((rule) => (
        <Rule key={rule.label} rule={rule} compact={compact}>
          {rule.label === 'Accepted work' && contribution.active ? <Tag tone="info">Published rule</Tag> : null}
        </Rule>
      ))}
    </dl>
  );
}

function Rule({ rule, compact, children }: { rule: PolicyRule; compact: boolean; children?: ReactNode }) {
  return (
    <>
      <dt>{rule.label}</dt>
      <dd>
        <span>{rule.value}</span>
        {children}
        {rule.note && !compact ? <span className="td-rules-note">{rule.note}</span> : null}
      </dd>
    </>
  );
}

export type PollStandingState =
  | { kind: 'anonymous' }
  | { kind: 'not-member' }
  | { kind: 'role-excluded'; role: string }
  | { kind: 'eligible-when-opens'; role: string }
  | { kind: 'not-in-roster'; openedAt: number | null }
  | { kind: 'can-vote'; weight: number; entry: PollVoterEntryDisplay | null; equalBallots: boolean }
  | { kind: 'closed' };

/** The viewer's own position in this poll, in one short notice. */
export function PollStanding({
  standing,
  phase,
  slug,
  viewerBallotLabel,
  viewerBallotWeight,
}: {
  standing: PollStandingState;
  phase: PollPhase;
  slug: string;
  viewerBallotLabel: string | null;
  viewerBallotWeight: number | null;
}) {
  let body: ReactNode;
  let action: ReactNode = null;
  let tone: 'accent' | 'neutral' = 'neutral';
  switch (standing.kind) {
    case 'anonymous':
      body =
        phase === 'open'
          ? 'Sign in to vote.'
          : phase === 'before'
            ? 'Sign in and join the project to vote.'
            : 'Voting has closed.';
      if (phase !== 'closed') {
        action = (
          <>
            <Link href="/auth/sign-in" className="td-btn td-btn-sm">
              Sign in
            </Link>
            <Link href="/auth/sign-up" className="td-btn td-btn-ghost td-btn-sm">
              Create account
            </Link>
          </>
        );
      }
      break;
    case 'not-member':
      body =
        phase === 'open'
          ? 'Only members in this poll’s roster can vote. Joining now covers polls that open later.'
          : phase === 'before'
            ? 'Join the project to vote. Membership is free.'
            : 'Voting has closed.';
      if (phase !== 'closed') {
        action = (
          <Link href={`/projects/${slug}`} className="td-btn td-btn-sm">
            About and join
          </Link>
        );
      }
      break;
    case 'role-excluded':
      body = `Your role (${roleLabel(standing.role)}) can read and discuss but does not vote in this project’s polls.`;
      break;
    case 'eligible-when-opens':
      body = `As a ${roleLabel(standing.role)} you can vote once voting opens.`;
      break;
    case 'not-in-roster':
      body = standing.openedAt
        ? `You joined after the roster froze on ${formatMoment(standing.openedAt)}, so this poll does not include you.`
        : 'You are not in this poll’s roster. Polls that open from now on include you.';
      break;
    case 'can-vote': {
      tone = 'accent';
      const entry = standing.entry;
      const sum = entry ? 1 + entry.roleWeight + entry.tenureWeight : standing.weight;
      const capped = entry !== null && sum > entry.totalWeight;
      const parts = entry
        ? [
            'base 1',
            entry.roleWeight > 0 ? `+${entry.roleWeight} as ${roleLabel(entry.role)}` : null,
            entry.tenureWeight > 0 ? `+${entry.tenureWeight} for time on the project` : null,
          ].filter((part): part is string => part !== null)
        : [];
      const breakdown =
        standing.equalBallots || !entry || parts.length === 1
          ? ''
          : ` (${parts.join(', ')}${capped ? `, capped at ${entry.totalWeight}` : ''})`;
      body = (
        <>
          You can vote. Your ballot counts <b>{standing.weight}</b>
          {breakdown}.{standing.equalBallots ? ' Every ballot in this poll counts 1.' : ''}
          {viewerBallotLabel ? (
            <>
              {' '}
              Your current ballot: <b>{viewerBallotLabel}</b>. Choosing another option replaces it.
            </>
          ) : (
            ' You can replace it while voting is open.'
          )}
        </>
      );
      break;
    }
    case 'closed':
      body = viewerBallotLabel ? (
        <>
          Voting has closed. Your ballot: <b>{viewerBallotLabel}</b>
          {viewerBallotWeight !== null ? `, counted as ${viewerBallotWeight}` : ''}.
        </>
      ) : (
        'Voting has closed.'
      );
      break;
  }
  return (
    <div className="td-notice" data-tone={tone}>
      <p>{body}</p>
      {action ? <div className="td-form-actions mt-1">{action}</div> : null}
    </div>
  );
}

/**
 * How ballots count in this poll: the frozen state, the saved rules as a table,
 * eligibility, and the frozen roster when one exists. The contribution row names
 * the rule this poll applies and says plainly that no confirmed-contribution
 * input exists yet.
 *
 * Without `roster`, the order and the frozen-at text are computed here as they
 * always were (server callers). With `roster`, both come from the server-built
 * display and are used as given, so a client render never sorts by the browser
 * locale or formats the moment itself.
 */
export function PollWeighting({
  policy,
  phase,
  legacyNoRoster,
  voteOpenedAt,
  snapshot,
  names,
  eligibleRoleLabels,
  votingMembersNow,
  roster,
}: {
  policy: PollWeightPolicy;
  phase: PollPhase;
  legacyNoRoster: boolean;
  voteOpenedAt: number | null;
  snapshot: readonly PollVoterEntryDisplay[];
  names: ReadonlyMap<string, string>;
  eligibleRoleLabels: readonly string[];
  votingMembersNow: number;
  roster?: PollRosterDisplay;
}) {
  const equal = isEqualWeightPolicy(policy);
  const rows = roster ? roster.rows : pollRosterRows(sortPollRoster(snapshot, names), names);
  const frozenAt = roster ? roster.frozenAt : voteOpenedAt !== null ? formatMoment(voteOpenedAt) : null;
  return (
    <div className="grid gap-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
      <p className="!m-0">
        {legacyNoRoster
          ? 'Every ballot counts 1. No roster was frozen.'
          : phase === 'before'
            ? `Roster and weights freeze when voting opens. ${plural(votingMembersNow, 'member', 'members')} eligible now.`
            : frozenAt !== null
              ? `Frozen ${frozenAt} · ${plural(snapshot.length, 'voter')}.`
              : null}
      </p>
      {legacyNoRoster ? null : <PolicyRulesTable policy={policy} compact />}
      <p className="td-more !mt-0">Eligible roles: {eligibleRoleLabels.join(', ')}.</p>
      {rows.length > 0 ? (
        <details className="td-details">
          <summary>
            Frozen roster <span className="td-details-note">{rows.length}</span>
          </summary>
          <ul className="td-roster border-t border-[var(--border-subtle)]">
            {rows.map((entry) => {
              const name = entry.name;
              const sum = 1 + entry.roleWeight + entry.tenureWeight;
              return (
                <li key={entry.userId}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
                      {name ?? 'No longer a member'}
                    </span>
                    <span className="shrink-0 text-[var(--text-primary)]">{entry.totalWeight}</span>
                  </div>
                  <p className="m-0 text-[12px] text-[var(--text-muted)]">
                    {roleLabel(entry.role)} at freeze
                    {equal
                      ? ''
                      : ` · base 1 + role ${entry.roleWeight} + tenure ${entry.tenureWeight}${
                          sum > entry.totalWeight ? ` = ${sum}, capped at ${entry.totalWeight}` : ''
                        }`}
                    {' · contributions not counted'}
                  </p>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
