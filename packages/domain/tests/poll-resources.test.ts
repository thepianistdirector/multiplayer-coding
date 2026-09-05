import { describe, expect, it } from 'vitest';
import {
  DomainError,
  normalizeProposalPoll,
  type PollDeveloperEstimate,
  type ProposalPollInput,
} from '../src/index.js';

function pollWithDeveloperEstimate(
  estimate: PollDeveloperEstimate | null | undefined,
): ProposalPollInput {
  const estimateInput =
    estimate === undefined ? {} : { estimatedDeveloperMinutes: estimate };
  return {
    options: [
      {
        key: 'bounded',
        label: 'Bounded',
        explanation: 'Deliver the bounded option.',
        estimatedTokens: null,
        ...estimateInput,
        risks: [],
      },
      {
        key: 'expanded',
        label: 'Expanded',
        explanation: 'Deliver the expanded option.',
        estimatedTokens: null,
        risks: [],
      },
    ],
  };
}

describe('poll developer estimates', () => {
  it('normalizes valid person-minute ranges and preserves an explicit zero estimate', () => {
    const estimated = normalizeProposalPoll(
      pollWithDeveloperEstimate({
        min: 0,
        max: 0,
        basis: '  scoped work breakdown  ',
        provenance: '  proposal author  ',
      }),
    );

    expect(estimated.options[0]?.estimatedDeveloperMinutes).toEqual({
      min: 0,
      max: 0,
      basis: 'scoped work breakdown',
      provenance: 'proposal author',
    });
  });

  it('normalizes omitted and null estimates to unknown', () => {
    expect(
      normalizeProposalPoll(pollWithDeveloperEstimate(undefined)).options[0]
        ?.estimatedDeveloperMinutes,
    ).toBeNull();
    expect(
      normalizeProposalPoll(pollWithDeveloperEstimate(null)).options[0]
        ?.estimatedDeveloperMinutes,
    ).toBeNull();
    expect(normalizeProposalPoll().options).toEqual([
      expect.objectContaining({ key: 'yes', estimatedDeveloperMinutes: null }),
      expect.objectContaining({ key: 'no', estimatedDeveloperMinutes: null }),
    ]);
  });

  it.each([
    { min: -1, max: 1, basis: 'work breakdown', provenance: 'author' },
    { min: 1.5, max: 2, basis: 'work breakdown', provenance: 'author' },
    { min: 3, max: 2, basis: 'work breakdown', provenance: 'author' },
    {
      min: 1,
      max: Number.MAX_SAFE_INTEGER + 1,
      basis: 'work breakdown',
      provenance: 'author',
    },
    { min: 1, max: 2, basis: '   ', provenance: 'author' },
    { min: 1, max: 2, basis: 'work breakdown', provenance: '' },
  ])('rejects invalid developer estimate %#', (estimate) => {
    expect(() => normalizeProposalPoll(pollWithDeveloperEstimate(estimate))).toThrow(
      DomainError,
    );
  });
});
