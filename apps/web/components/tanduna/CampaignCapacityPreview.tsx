'use client';

import React, { useMemo, useState } from 'react';
import type { ScopedProposalView } from '@multiplayer/server';
import {
  capacitySlider,
  compareTheoreticalCapacity,
  formatDeveloperRange,
  formatInteger,
} from '../../lib/campaign-discovery';
import styles from './CampaignCapacityPreview.module.css';

type ProposalOptionSummary = ScopedProposalView['options'][number];

function initialOption(options: readonly ProposalOptionSummary[], recommendedKey: string | null) {
  return (
    options.find((option) => option.key === recommendedKey && option.estimatedTokens !== null) ??
    options.find((option) => option.estimatedTokens !== null) ??
    options[0]
  );
}

export function CampaignCapacityPreview({
  options,
  recommendation,
}: {
  options: ProposalOptionSummary[];
  recommendation: ScopedProposalView['proposal']['advisory'];
}) {
  const recommendedKey = recommendation?.recommendedOptionKey ?? null;
  const first = initialOption(options, recommendedKey);
  const [selectedKey, setSelectedKey] = useState(first?.key ?? '');
  const selected = options.find((option) => option.key === selectedKey) ?? first;
  const slider = capacitySlider(selected?.estimatedTokens ?? null);
  const [capacity, setCapacity] = useState(slider?.initial ?? 0);
  const comparison = useMemo(
    () => compareTheoreticalCapacity(capacity, selected?.estimatedTokens ?? null),
    [capacity, selected],
  );

  if (!selected) {
    return <p className={styles.empty}>No structured alternatives were recorded for this proposal.</p>;
  }

  const developerRange = formatDeveloperRange(selected.estimatedDeveloperMinutes);
  const comparisonCopy =
    comparison.kind === 'below'
      ? {
          title: 'Below the saved range',
          body: `${formatInteger(comparison.difference)} tokens short of the lower estimate.`,
        }
      : comparison.kind === 'within'
        ? {
            title: 'Inside the saved range',
            body: 'Your hypothetical capacity sits between the lower and upper estimates.',
          }
        : comparison.kind === 'above'
          ? {
              title: 'Above the saved range',
              body: `${formatInteger(comparison.difference)} tokens beyond the upper estimate.`,
            }
          : {
              title: 'No token comparison available',
              body: 'This option has no saved token estimate.',
            };

  function selectOption(option: ProposalOptionSummary) {
    setSelectedKey(option.key);
    const nextSlider = capacitySlider(option.estimatedTokens);
    if (nextSlider) setCapacity(nextSlider.initial);
  }

  // Decorative scale under the native range: where the saved estimate sits on the
  // same 0..max axis, and where the hypothetical value sits. The text comparison
  // below remains the accessible statement; this only makes the relation visible.
  const percent = (value: number) => (slider ? Math.min(100, Math.max(0, (value / slider.max) * 100)) : 0);
  const band =
    slider && selected.estimatedTokens
      ? {
          left: percent(selected.estimatedTokens.min),
          width: percent(selected.estimatedTokens.max) - percent(selected.estimatedTokens.min),
        }
      : null;

  return (
    <div className={styles.preview}>
      <fieldset className={styles.choices}>
        <legend>Choose one alternative to preview</legend>
        <p className={styles.choiceHelp} id="capacity-alternatives-help">
          These options belong to one proposal. They are alternatives, not additive milestones.
        </p>
        <div className={styles.choiceGrid}>
          {options.map((option) => (
            <label key={option.key} className={styles.choice} data-selected={option.key === selected.key}>
              <input
                type="radio"
                name="capacity-option"
                value={option.key}
                checked={option.key === selected.key}
                aria-describedby="capacity-alternatives-help"
                onChange={() => selectOption(option)}
              />
              <span>
                <b>{option.label}</b>
                {option.key === recommendedKey ? <small>Saved recommendation</small> : null}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className={styles.selectedStory}>
        <p>{selected.explanation || 'No explanation was recorded for this alternative.'}</p>
      </div>

      <div className={styles.workbench}>
        <div className={styles.control}>
          <div className={styles.controlHead}>
            <label htmlFor="theoretical-capacity">Try a hypothetical token capacity</label>
            {slider ? (
              <output htmlFor="theoretical-capacity">{formatInteger(capacity)} tokens</output>
            ) : selected.estimatedTokens ? (
              <span className={styles.unavailable}>Saved range: 0 tokens</span>
            ) : (
              <span className={styles.unavailable}>Token estimate unavailable</span>
            )}
          </div>
          {slider ? (
            <>
              <input
                id="theoretical-capacity"
                type="range"
                min={slider.min}
                max={slider.max}
                step={slider.step}
                value={capacity}
                aria-describedby="capacity-comparison-limit"
                onChange={(event) => setCapacity(Number(event.currentTarget.value))}
              />
              <div className={styles.rangeLabels} aria-hidden="true">
                <span>0</span>
                <span>{formatInteger(slider.max)}</span>
              </div>
              {band ? (
                <div className={styles.scale} aria-hidden="true">
                  <div className={styles.scaleTrack}>
                    <span className={styles.scaleBand} style={{ left: `${band.left}%`, width: `${band.width}%` }} />
                    <span className={styles.scaleMarker} style={{ left: `${percent(capacity)}%` }} />
                  </div>
                  <p className={styles.scaleLegend}>
                    <span>
                      <i data-swatch="band" /> Saved estimate range
                    </span>
                    <span>
                      <i data-swatch="marker" /> Your hypothetical capacity
                    </span>
                  </p>
                </div>
              ) : null}
            </>
          ) : (
            <p className={styles.noControl}>
              {selected.estimatedTokens
                ? 'The saved token estimate is zero, so there is no range to adjust.'
                : 'Add a saved token estimate to compare hypothetical capacity.'}
            </p>
          )}

          <div className={styles.comparison} data-fit={comparison.kind} aria-live="polite">
            <span className={styles.orb} aria-hidden="true" />
            <div>
              <b>{comparisonCopy.title}</b>
              <p>{comparisonCopy.body}</p>
            </div>
          </div>
        </div>

        <details className={styles.planningDetails}>
          <summary>Estimate basis, sources, and unknowns</summary>
          <dl className={styles.facts}>
            <div>
              <dt>Token estimate</dt>
              <dd>
                {selected.estimatedTokens
                  ? `${formatInteger(selected.estimatedTokens.min)} - ${formatInteger(selected.estimatedTokens.max)}`
                  : 'Not recorded'}
              </dd>
            </div>
            {selected.estimatedTokens ? (
              <>
                <div>
                  <dt>Basis</dt>
                  <dd>{selected.estimatedTokens.basis}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{selected.estimatedTokens.provenance}</dd>
                </div>
              </>
            ) : null}
            <div>
              <dt>Developer effort</dt>
              <dd>{developerRange ?? 'Not recorded'}</dd>
            </div>
            {selected.estimatedDeveloperMinutes ? (
              <>
                <div>
                  <dt>Effort basis</dt>
                  <dd>{selected.estimatedDeveloperMinutes.basis}</dd>
                </div>
                <div>
                  <dt>Effort source</dt>
                  <dd>{selected.estimatedDeveloperMinutes.provenance}</dd>
                </div>
              </>
            ) : null}
            <div>
              <dt>Unknowns</dt>
              <dd>
                {selected.risks.length > 0 ? (
                  <ul>
                    {selected.risks.map((risk, index) => (
                      <li key={index}>{risk}</li>
                    ))}
                  </ul>
                ) : (
                  'No risks were recorded for this option; unrecorded risks remain unknown.'
                )}
              </dd>
            </div>
          </dl>
        </details>
      </div>

      {recommendation ? (
        <details className={styles.recommendation}>
          <summary>Saved recommendation details</summary>
          <dl>
            <div>
              <dt>Explanation</dt>
              <dd>{recommendation.explanation}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{recommendation.source}</dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd>{recommendation.model}</dd>
            </div>
            <div>
              <dt>Provenance</dt>
              <dd>{recommendation.provenance}</dd>
            </div>
          </dl>
        </details>
      ) : null}

      <p className={styles.disclaimer} id="capacity-comparison-limit">
        Planning scenario only. This does not promise delivery, and token capacity alone does not determine whether the
        option ships.
      </p>
    </div>
  );
}
