import { describe, expect, it } from 'vitest';
import {
  DomainError,
  normalizePollPolicy,
  normalizeProposalPoll,
  snapshotPollVoters,
} from '../src/index.js';

describe('structured poll governance', () => {
  it('normalizes legacy proposals to equal-weight yes/no polls', () => {
    const poll = normalizeProposalPoll();
    expect(poll.options.map((option) => option.key)).toEqual(['yes', 'no']);
    expect(poll.policy).toMatchObject({ baseWeight: 1, roleWeightCap: 0, tenureWeightCap: 0, totalWeightCap: 1 });
  });

  it('validates structured option metadata and advisory references', () => {
    expect(() => normalizeProposalPoll({ options: [] })).toThrow(DomainError);
    expect(() => normalizeProposalPoll({
      options: [
        { key: 'a', label: 'A', explanation: 'A', estimatedTokens: { min: 2, max: 1, basis: 'estimate', provenance: 'author' }, risks: [] },
        { key: 'b', label: 'B', explanation: 'B', estimatedTokens: { min: 1, max: 2, basis: 'estimate', provenance: 'author' }, risks: [] },
      ],
    })).toThrowError(/minimum cannot exceed maximum/);
    expect(() => normalizeProposalPoll({
      options: [
        { key: 'a', label: 'A', explanation: 'A', estimatedTokens: { min: 1, max: 2, basis: 'estimate', provenance: 'author' }, risks: [] },
        { key: 'b', label: 'B', explanation: 'B', estimatedTokens: { min: 1, max: 2, basis: 'estimate', provenance: 'author' }, risks: [] },
      ],
      advisory: { recommendedOptionKey: 'c', explanation: 'Why', source: 'assistant', model: 'model', provenance: 'draft' },
    })).toThrowError(/must reference/);
  });

  it('computes deterministic role and tenure additions with component and total caps', () => {
    expect(normalizePollPolicy({
      roleWeights: { MEMBER: 2 },
      tenureUnitDays: 30,
      tenureWeightPerUnit: 2,
      tenureWeightCap: 4,
    }).totalWeightCap).toBe(7);
    const policy = normalizePollPolicy({
      roleWeights: { OWNER: 8, MEMBER: 2 },
      roleWeightCap: 5,
      tenureUnitDays: 30,
      tenureWeightPerUnit: 2,
      tenureWeightCap: 4,
      totalWeightCap: 8,
    });
    const openedAt = 200 * 24 * 60 * 60 * 1000;
    const snapshots = snapshotPollVoters([
      { userId: 'owner', role: 'OWNER', memberSince: 0, eligible: true },
      { userId: 'observer', role: 'OBSERVER', memberSince: 0, eligible: false },
    ], policy, openedAt);
    expect(snapshots).toEqual([expect.objectContaining({
      userId: 'owner', baseWeight: 1, roleWeight: 5, tenureWeight: 4,
      contributionWeight: 0, contributionStatus: 'UNAVAILABLE', totalWeight: 8,
    })]);
  });

  it('rejects contribution weighting while no verified contribution source exists', () => {
    expect(() => normalizePollPolicy({ tenureWeightPerUnit: 1 })).toThrowError(
      /tenureWeightCap is required/,
    );
    expect(() => normalizePollPolicy({ contributionWeightPerUnit: 1, contributionWeightCap: 2 }))
      .toThrowError(/unavailable/);
  });
});
