import Link from 'next/link';
import type { ScopedProposalView } from '@multiplayer/server';
import { formatDeveloperRange, formatTokenRange, percentOf } from '../../lib/poll-form';
import { Tag } from './Tag';
import { plural } from './labels';

export type PollOption = ScopedProposalView['options'][number];
export type PollTally = ScopedProposalView['weightedTallies'][number];
export type PollOutcome = ScopedProposalView['weightedOutcome'];

/** before: voting not yet opened; open: ballots accepted; closed: decided, deferred or ended. */
export type PollPhase = 'before' | 'open' | 'closed';

export function optionLabel(options: readonly PollOption[], key: string): string {
  return options.find((option) => option.key === key)?.label ?? key;
}

/**
 * Estimate rows for the option's fact list. Missing estimates stay visibly
 * missing when another option has one. Rendered inside a `<dl class="td-kv">`.
 */
export function PollEstimate({
  estimate,
  showMissing,
}: {
  estimate: PollOption['estimatedTokens'];
  showMissing: boolean;
}) {
  if (!estimate) {
    return showMissing ? (
      <>
        <dt>Estimate</dt>
        <dd>Not recorded for this option.</dd>
      </>
    ) : null;
  }
  return (
    <>
      <dt>Estimate</dt>
      <dd>
        <b>{formatTokenRange(estimate.min, estimate.max)}</b>{' '}
        <span className="text-[var(--text-muted)]">(estimate)</span>
      </dd>
      <dt>Basis</dt>
      <dd>{estimate.basis.trim() || 'not stated'}</dd>
      <dt>Source</dt>
      <dd>{estimate.provenance.trim() || 'not stated'}</dd>
    </>
  );
}

function TallyLine({
  tally,
  totalWeight,
  equalBallots,
}: {
  tally: PollTally;
  totalWeight: number;
  equalBallots: boolean;
}) {
  const share = percentOf(tally.weight, totalWeight);
  return (
    <div className="grid gap-1.5">
      {totalWeight > 0 ? (
        <div className="td-meter" aria-hidden="true">
          <span style={{ width: `${share}%` }} />
        </div>
      ) : null}
      <p className="td-tally">
        {equalBallots ? (
          <b>{plural(tally.ballots, 'ballot')}</b>
        ) : (
          <>
            <b>{tally.weight} weight</b>
            <span>{plural(tally.ballots, 'ballot')}</span>
          </>
        )}
      </p>
    </div>
  );
}

/**
 * Option comparison at the decision point. Every option shows the same facts in
 * the same order: title, meaning, estimate with basis and source, risks, and the
 * running tally once voting has opened. With `choice` set, each option carries a
 * radio for the ballot form the caller wraps around this list. The "Recommended"
 * tag links to the saved recommendation: the local anchor on the proposal page,
 * or the proposal's own page when the list is shown elsewhere.
 */
export function PollOptionList({
  options,
  tallies,
  outcome,
  totalWeight,
  phase,
  equalBallots,
  recommendedKey,
  viewerBallot,
  choice,
  recommendationHref = '#recommendation',
}: {
  options: readonly PollOption[];
  tallies: readonly PollTally[];
  outcome: PollOutcome;
  totalWeight: number;
  phase: PollPhase;
  equalBallots: boolean;
  recommendedKey: string | null;
  viewerBallot: string | null;
  choice: { name: string } | null;
  recommendationHref?: string;
}) {
  const structured = options.some((option) => option.explanation.trim().length > 0);
  const anyEstimate = options.some((option) => option.estimatedTokens !== null);
  const anyDeveloperEstimate = options.some((option) => option.estimatedDeveloperMinutes != null);
  const anyRisk = options.some((option) => option.risks.length > 0);
  const showTallies = phase !== 'before';
  return (
    <>
      <ul className="td-options">
        {options.map((option) => {
          const tally = tallies.find((item) => item.optionKey === option.key) ?? {
            optionKey: option.key,
            ballots: 0,
            weight: 0,
          };
          const leads = outcome.kind !== 'NO_VOTES' && outcome.optionKeys.includes(option.key);
          const radioId = `ballot-${option.key}`;
          const explanationId = `option-${option.key}-explanation`;
          const hasExplanation = option.explanation.trim().length > 0;
          return (
            <li
              key={option.id}
              className="td-option"
              data-mine={viewerBallot === option.key ? 'true' : undefined}
              data-leading={leads && outcome.kind === 'WINNER' ? 'true' : undefined}
            >
              {choice ? (
                <input
                  type="radio"
                  id={radioId}
                  name={choice.name}
                  value={option.key}
                  defaultChecked={viewerBallot === option.key}
                  required
                  aria-describedby={hasExplanation ? explanationId : undefined}
                  className="td-option-radio"
                />
              ) : null}
              <div className="td-option-body">
                <div className="td-option-head">
                  {choice ? (
                    <label htmlFor={radioId} className="td-option-title">
                      {option.label}
                    </label>
                  ) : (
                    <h3 className="td-option-title">{option.label}</h3>
                  )}
                  {recommendedKey === option.key ? (
                    recommendationHref.startsWith('#') ? (
                      <a href={recommendationHref} className="no-underline">
                        <Tag tone="info">Recommended</Tag>
                      </a>
                    ) : (
                      <Link href={recommendationHref} className="no-underline">
                        <Tag tone="info">Recommended</Tag>
                      </Link>
                    )
                  ) : null}
                  {viewerBallot === option.key ? <Tag tone="accent">Your ballot</Tag> : null}
                  {leads ? (
                    outcome.kind === 'WINNER' ? (
                      <Tag tone="success">{phase === 'open' ? 'Leading' : 'Most weight'}</Tag>
                    ) : (
                      <Tag tone="warning">Tied</Tag>
                    )
                  ) : null}
                  {showTallies && totalWeight > 0 ? (
                    <span className="td-option-share">{percentOf(tally.weight, totalWeight)}%</span>
                  ) : null}
                </div>
                {hasExplanation ? (
                  <p id={explanationId} className="td-option-text">
                    {option.explanation}
                  </p>
                ) : null}
                {structured && (anyEstimate || anyDeveloperEstimate || anyRisk) ? (
                  <dl className="td-kv">
                    {anyEstimate ? (
                      <PollEstimate estimate={option.estimatedTokens} showMissing />
                    ) : null}
                    {anyDeveloperEstimate ? (
                      <>
                        <dt>Developer effort</dt>
                        <dd>
                          {option.estimatedDeveloperMinutes ? (
                            <>
                              <b>
                                {formatDeveloperRange(
                                  option.estimatedDeveloperMinutes.min,
                                  option.estimatedDeveloperMinutes.max,
                                )}
                              </b>{' '}
                              <span className="text-[var(--text-muted)]">(estimate)</span>
                            </>
                          ) : (
                            'Not recorded for this option.'
                          )}
                        </dd>
                        {option.estimatedDeveloperMinutes ? (
                          <>
                            <dt>Effort basis</dt>
                            <dd>{option.estimatedDeveloperMinutes.basis}</dd>
                            <dt>Effort source</dt>
                            <dd>{option.estimatedDeveloperMinutes.provenance}</dd>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {anyRisk ? (
                      <>
                        <dt>Risks</dt>
                        <dd>
                          {option.risks.length > 0 ? (
                            <ul>
                              {option.risks.map((risk, index) => (
                                <li key={index}>{risk}</li>
                              ))}
                            </ul>
                          ) : (
                            'None recorded.'
                          )}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                ) : null}
                {showTallies ? (
                  <TallyLine tally={tally} totalWeight={totalWeight} equalBallots={equalBallots} />
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {anyEstimate || anyDeveloperEstimate ? (
        <p className="td-more">Estimates, with their basis and source. Not measured use.</p>
      ) : null}
    </>
  );
}

/** The running or final tally as one sentence. Shared by the poll page and the landing scenes. */
export function outcomeSentence({
  outcome,
  options,
  totalWeight,
  phase,
  equalBallots,
}: {
  outcome: PollOutcome;
  options: readonly PollOption[];
  totalWeight: number;
  phase: Exclude<PollPhase, 'before'>;
  equalBallots: boolean;
}): string {
  const labels = outcome.optionKeys.map((key) => optionLabel(options, key));
  const share = percentOf(outcome.weight, totalWeight);
  const unit = equalBallots ? 'ballots' : 'weight';
  if (outcome.kind === 'NO_VOTES')
    return phase === 'open' ? 'No ballots yet.' : 'No ballots were cast.';
  if (outcome.kind === 'WINNER') {
    return phase === 'open'
      ? `${labels[0]} leads with ${outcome.weight} of ${totalWeight} ${unit} (${share}%).`
      : `${labels[0]} received the most ${unit}: ${outcome.weight} of ${totalWeight} (${share}%).`;
  }
  return `Tied between ${labels.join(' and ')} at ${outcome.weight} ${unit} each.`;
}

/** The running or final tally in one sentence, kept separate from the maintainer's decision. */
export function PollOutcomeSummary({
  outcome,
  options,
  totalVotes,
  totalWeight,
  phase,
  equalBallots,
}: {
  outcome: PollOutcome;
  options: readonly PollOption[];
  totalVotes: number;
  totalWeight: number;
  phase: Exclude<PollPhase, 'before'>;
  equalBallots: boolean;
}) {
  const sentence = outcomeSentence({ outcome, options, totalWeight, phase, equalBallots });
  return (
    <div className="td-box mt-3">
      <p className="td-box-title">{phase === 'open' ? 'Running result' : 'Final tally'}</p>
      <p className="mt-1 text-[14px] text-[var(--text-primary)]">{sentence}</p>
      <p className="td-box-text">
        {equalBallots
          ? `${plural(totalVotes, 'ballot')}, each counting 1.`
          : `${plural(totalVotes, 'ballot')} · ${totalWeight} total weight.`}
      </p>
    </div>
  );
}
