import { DomainError } from './errors.js';
import { PROJECT_ROLES, type ProjectRole } from './types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export type PollMode = 'LEGACY_EQUAL' | 'SNAPSHOT_WEIGHTED';

export interface PollTokenEstimate {
  min: number;
  max: number;
  basis: string;
  provenance: string;
}

export type PollDeveloperEstimate = PollTokenEstimate;

export interface PollOptionInput {
  key: string;
  label: string;
  explanation: string;
  estimatedTokens: PollTokenEstimate | null;
  /** Aggregate developer effort in person-minutes, not elapsed duration. */
  estimatedDeveloperMinutes?: PollDeveloperEstimate | null;
  risks: string[];
}

export interface PollAdvisoryInput {
  recommendedOptionKey: string;
  explanation: string;
  source: string;
  model: string;
  provenance: string;
}

export interface PollWeightPolicyInput {
  roleWeights?: Partial<Record<ProjectRole, number>>;
  roleWeightCap?: number;
  tenureUnitDays?: number;
  tenureWeightPerUnit?: number;
  tenureWeightCap?: number;
  contributionWeightPerUnit?: number;
  contributionWeightCap?: number;
  totalWeightCap?: number;
}

export interface PollWeightPolicy {
  baseWeight: 1;
  roleWeights: Partial<Record<ProjectRole, number>>;
  roleWeightCap: number;
  tenureUnitDays: number;
  tenureWeightPerUnit: number;
  tenureWeightCap: number;
  contributionWeightPerUnit: 0;
  contributionWeightCap: 0;
  totalWeightCap: number;
}

export interface ProposalPollInput {
  options?: PollOptionInput[];
  advisory?: PollAdvisoryInput | null;
  policy?: PollWeightPolicyInput;
}

export interface PollOptionAnalysisInput {
  key: string;
  estimatedTokens: PollTokenEstimate | null;
  estimatedDeveloperMinutes: PollDeveloperEstimate | null;
  risks: string[];
}

export interface ProposalAnalysisUpdateInput {
  expectedRevision: number;
  options: PollOptionAnalysisInput[];
  advisory: PollAdvisoryInput | null;
}

export interface NormalizedProposalAnalysisUpdate {
  expectedRevision: number;
  options: PollOptionAnalysisInput[];
  advisory: PollAdvisoryInput | null;
}

export interface NormalizedProposalPoll {
  options: PollOptionInput[];
  advisory: PollAdvisoryInput | null;
  policy: PollWeightPolicy;
}

export interface PollVoterInput {
  userId: string;
  role: ProjectRole;
  memberSince: number;
  eligible: boolean;
}

export interface PollVoterSnapshot {
  userId: string;
  role: ProjectRole;
  memberSince: number;
  capturedAt: number;
  baseWeight: 1;
  roleWeight: number;
  tenureWeight: number;
  contributionWeight: 0;
  contributionStatus: 'UNAVAILABLE';
  totalWeight: number;
}

function invalid(message: string, details: Record<string, unknown> = {}): never {
  throw new DomainError('INVALID_INPUT', message, details);
}

function nonNegativeInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) invalid(`${field} must be a non-negative integer`);
  return value as number;
}

function positiveInteger(value: unknown, field: string): number {
  const parsed = nonNegativeInteger(value, field);
  if (parsed === 0) invalid(`${field} must be greater than zero`);
  return parsed;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) invalid(`${field} is required`);
  return value.trim();
}

export function normalizePollPolicy(input: PollWeightPolicyInput = {}): PollWeightPolicy {
  const roleWeights: Partial<Record<ProjectRole, number>> = {};
  for (const [role, rawWeight] of Object.entries(input.roleWeights ?? {})) {
    if (!(PROJECT_ROLES as readonly string[]).includes(role)) invalid(`roleWeights.${role} is invalid`);
    roleWeights[role as ProjectRole] = nonNegativeInteger(rawWeight, `roleWeights.${role}`);
  }
  const largestRoleWeight = Math.max(0, ...Object.values(roleWeights));
  const roleWeightCap = nonNegativeInteger(input.roleWeightCap ?? largestRoleWeight, 'roleWeightCap');
  const tenureWeightPerUnit = nonNegativeInteger(
    input.tenureWeightPerUnit ?? 0,
    'tenureWeightPerUnit',
  );
  const tenureUnitDays = positiveInteger(
    input.tenureUnitDays ?? (tenureWeightPerUnit > 0 ? 30 : 1),
    'tenureUnitDays',
  );
  const tenureWeightCap = nonNegativeInteger(input.tenureWeightCap ?? 0, 'tenureWeightCap');
  if (tenureWeightPerUnit > 0 && input.tenureWeightCap === undefined) {
    invalid('tenureWeightCap is required when tenure weighting is configured');
  }
  if (tenureWeightCap > 0 && tenureWeightPerUnit === 0) {
    invalid('tenureWeightPerUnit is required when tenureWeightCap is configured');
  }
  const contributionWeightPerUnit = nonNegativeInteger(
    input.contributionWeightPerUnit ?? 0,
    'contributionWeightPerUnit',
  );
  const contributionWeightCap = nonNegativeInteger(
    input.contributionWeightCap ?? 0,
    'contributionWeightCap',
  );
  if (contributionWeightPerUnit !== 0 || contributionWeightCap !== 0) {
    invalid('Contribution weighting is unavailable until verified contribution records exist');
  }
  const defaultTotalCap = 1 + roleWeightCap + tenureWeightCap;
  const totalWeightCap = positiveInteger(input.totalWeightCap ?? defaultTotalCap, 'totalWeightCap');
  return {
    baseWeight: 1,
    roleWeights,
    roleWeightCap,
    tenureUnitDays,
    tenureWeightPerUnit,
    tenureWeightCap,
    contributionWeightPerUnit: 0,
    contributionWeightCap: 0,
    totalWeightCap,
  };
}

function normalizeTokenEstimate(value: PollTokenEstimate, optionKey: string): PollTokenEstimate {
  const min = nonNegativeInteger(value?.min, `options.${optionKey}.estimatedTokens.min`);
  const max = nonNegativeInteger(value?.max, `options.${optionKey}.estimatedTokens.max`);
  if (min > max) invalid('Estimated token minimum cannot exceed maximum', { optionKey, min, max });
  return {
    min,
    max,
    basis: requiredText(value?.basis, `options.${optionKey}.estimatedTokens.basis`),
    provenance: requiredText(value?.provenance, `options.${optionKey}.estimatedTokens.provenance`),
  };
}

function normalizeDeveloperEstimate(
  value: PollDeveloperEstimate,
  optionKey: string,
): PollDeveloperEstimate {
  const min = nonNegativeInteger(
    value?.min,
    `options.${optionKey}.estimatedDeveloperMinutes.min`,
  );
  const max = nonNegativeInteger(
    value?.max,
    `options.${optionKey}.estimatedDeveloperMinutes.max`,
  );
  if (min > max) {
    invalid('Estimated developer-minute minimum cannot exceed maximum', { optionKey, min, max });
  }
  return {
    min,
    max,
    basis: requiredText(value?.basis, `options.${optionKey}.estimatedDeveloperMinutes.basis`),
    provenance: requiredText(
      value?.provenance,
      `options.${optionKey}.estimatedDeveloperMinutes.provenance`,
    ),
  };
}

function normalizeRisks(value: unknown, optionKey: string): string[] {
  if (!Array.isArray(value)) invalid(`options.${optionKey}.risks must be an array`);
  return value.map((risk, index) => requiredText(risk, `options.${optionKey}.risks.${index}`));
}

function normalizeAdvisory(
  input: PollAdvisoryInput | null,
  optionKeys: ReadonlySet<string>,
): PollAdvisoryInput | null {
  if (input === null) return null;
  const recommendedOptionKey = requiredText(
    input?.recommendedOptionKey,
    'advisory.recommendedOptionKey',
  );
  if (!optionKeys.has(recommendedOptionKey)) {
    invalid('Advisory recommendation must reference a poll option', { recommendedOptionKey });
  }
  return {
    recommendedOptionKey,
    explanation: requiredText(input?.explanation, 'advisory.explanation'),
    source: requiredText(input?.source, 'advisory.source'),
    model: requiredText(input?.model, 'advisory.model'),
    provenance: requiredText(input?.provenance, 'advisory.provenance'),
  };
}

export function normalizeProposalAnalysisUpdate(
  input: ProposalAnalysisUpdateInput,
  existingOptionKeys: readonly string[],
): NormalizedProposalAnalysisUpdate {
  const expectedRevision = positiveInteger(input?.expectedRevision, 'expectedRevision');
  if (!Array.isArray(input?.options)) invalid('Poll option analysis must be an array');
  if (input.options.length !== existingOptionKeys.length) {
    invalid('Poll option analysis must preserve every existing option');
  }

  const optionKeys = new Set(existingOptionKeys);
  const options = existingOptionKeys.map((existingKey, index) => {
    const option = input.options[index];
    if (!option || option.key !== existingKey) {
      invalid('Poll option analysis must preserve option keys and order', {
        index,
        expectedOptionKey: existingKey,
      });
    }
    return {
      key: existingKey,
      estimatedTokens:
        option.estimatedTokens === null
          ? null
          : normalizeTokenEstimate(option.estimatedTokens, existingKey),
      estimatedDeveloperMinutes:
        option.estimatedDeveloperMinutes === null
          ? null
          : normalizeDeveloperEstimate(option.estimatedDeveloperMinutes, existingKey),
      risks: normalizeRisks(option.risks, existingKey),
    };
  });
  if (input.advisory === undefined) invalid('advisory must be provided');
  return {
    expectedRevision,
    options,
    advisory: normalizeAdvisory(input.advisory, optionKeys),
  };
}

export function normalizeProposalPoll(input?: ProposalPollInput): NormalizedProposalPoll {
  if (input?.options === undefined) {
    if (input?.advisory) invalid('An advisory recommendation requires structured options');
    return {
      options: [
        {
          key: 'yes',
          label: 'Yes',
          explanation: '',
          estimatedTokens: null,
          estimatedDeveloperMinutes: null,
          risks: [],
        },
        {
          key: 'no',
          label: 'No',
          explanation: '',
          estimatedTokens: null,
          estimatedDeveloperMinutes: null,
          risks: [],
        },
      ],
      advisory: null,
      policy: normalizePollPolicy(input?.policy),
    };
  }
  if (!Array.isArray(input.options)) invalid('Poll options must be an array');
  if (input.options.length < 2) invalid('A poll requires at least two options');
  const seen = new Set<string>();
  const options = input.options.map((option) => {
    const key = requiredText(option.key, 'option.key');
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(key)) invalid('Option key is invalid', { key });
    if (seen.has(key)) invalid('Poll option keys must be unique', { key });
    seen.add(key);
    const risks = normalizeRisks(option.risks, key);
    return {
      key,
      label: requiredText(option.label, `options.${key}.label`),
      explanation: requiredText(option.explanation, `options.${key}.explanation`),
      estimatedTokens:
        option.estimatedTokens === null ? null : normalizeTokenEstimate(option.estimatedTokens, key),
      estimatedDeveloperMinutes:
        option.estimatedDeveloperMinutes == null
          ? null
          : normalizeDeveloperEstimate(option.estimatedDeveloperMinutes, key),
      risks,
    };
  });
  const advisory = normalizeAdvisory(input.advisory ?? null, seen);
  return { options, advisory, policy: normalizePollPolicy(input.policy) };
}

function cappedProduct(units: number, perUnit: number, cap: number): number {
  if (units === 0 || perUnit === 0 || cap === 0) return 0;
  if (units >= Math.ceil(cap / perUnit)) return cap;
  return Math.min(cap, units * perUnit);
}

export function snapshotPollVoters(
  voters: readonly PollVoterInput[],
  policy: PollWeightPolicy,
  capturedAt: number,
): PollVoterSnapshot[] {
  if (!Number.isSafeInteger(capturedAt) || capturedAt < 0) invalid('capturedAt must be an epoch millisecond integer');
  return voters
    .filter((voter) => voter.eligible)
    .map<PollVoterSnapshot>((voter) => {
      if (
        !Number.isSafeInteger(voter.memberSince) ||
        voter.memberSince < 0 ||
        voter.memberSince > capturedAt
      ) {
        invalid('Member tenure timestamp is invalid', { userId: voter.userId });
      }
      const roleWeight = Math.min(policy.roleWeightCap, policy.roleWeights[voter.role] ?? 0);
      const tenureUnits = Math.floor(
        (capturedAt - voter.memberSince) / (policy.tenureUnitDays * DAY_MS),
      );
      const tenureWeight = cappedProduct(
        tenureUnits,
        policy.tenureWeightPerUnit,
        policy.tenureWeightCap,
      );
      return {
        userId: voter.userId,
        role: voter.role,
        memberSince: voter.memberSince,
        capturedAt,
        baseWeight: 1,
        roleWeight,
        tenureWeight,
        contributionWeight: 0,
        contributionStatus: 'UNAVAILABLE',
        totalWeight: Math.min(policy.totalWeightCap, 1 + roleWeight + tenureWeight),
      };
    })
    .sort((left, right) => left.userId.localeCompare(right.userId));
}
