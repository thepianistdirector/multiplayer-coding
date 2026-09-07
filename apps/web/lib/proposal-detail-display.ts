/*
 * Explicit display projection for the proposal detail page.
 *
 * The page renders through one synchronous client boundary
 * (`components/tanduna/ProposalDetailView`). Everything that crosses it is plain
 * data built here on the server by picking fields by name: no backend object is
 * spread, no scoped view, project or member record travels whole, and the frozen
 * task plan arrives only as the established `TaskPlanDisplay` DTO. Authorization,
 * standing and every gate are computed on the server and passed as values.
 *
 * Type-only imports keep this module free of server or domain runtime code, so
 * the client view can import these types without pulling either in.
 */
import type { PollAdvisoryInput, PollWeightPolicy, ProjectRole } from '@multiplayer/domain';
import type { ScopedProposalView } from '@multiplayer/server';
import type { PollPhase } from '../components/tanduna/PollOptions';
import type { PollRosterDisplay, PollStandingState, PollVoterEntryDisplay } from '../components/tanduna/PollPolicy';
import type { Tone } from '../components/tanduna/labels';
import { POLICY_ROLES } from './poll-form';
import type { ProposalAnchor } from './proposal-presentation';
import type { TaskPlanDisplay } from './task-plan-display';

type BackendOption = ScopedProposalView['options'][number];
type BackendTally = ScopedProposalView['weightedTallies'][number];
type BackendOutcome = ScopedProposalView['weightedOutcome'];
type BackendEstimate = NonNullable<BackendOption['estimatedTokens']>;

/**
 * The option facts the comparison list prints; keys and ids identify radios and
 * rows, and `sortOrder` is the saved ordering field the presenter's input type
 * carries.
 */
export type ProposalOptionDisplay = Pick<
  BackendOption,
  'id' | 'key' | 'label' | 'explanation' | 'sortOrder' | 'estimatedTokens' | 'estimatedDeveloperMinutes' | 'risks'
>;

export type ProposalTallyDisplay = Pick<BackendTally, 'optionKey' | 'ballots' | 'weight'>;

/** Outcome as the tally sentence and option tags read it: kind, the leading keys and their weight. */
export type ProposalOutcomeDisplay = BackendOutcome;

/** A roster entry as the backend records it; only the display fields are read from it. */
type BackendVoterEntry = PollVoterEntryDisplay;

export interface ProposalChannelDisplay {
  id: string;
  name: string;
}

export interface ProposalApprovedOptionDisplay {
  key: string;
  label: string;
  explanation: string;
}

/** Server-action references the view binds to its forms. Hidden fields stay in the view's markup. */
export interface ProposalDetailActions {
  castBallot: (formData: FormData) => Promise<void>;
  openVoting: (formData: FormData) => Promise<void>;
  decide: (formData: FormData) => Promise<void>;
  toTask: (formData: FormData) => Promise<void>;
}

/** Everything the proposal page shows, as values. Built on the server; rendered on the client. */
export interface ProposalDetailDisplay {
  project: { slug: string; name: string };
  proposal: {
    id: string;
    title: string;
    revision: number;
    body: string;
    status: string;
    legacyEqual: boolean;
  };
  notice: string | null;
  phase: PollPhase;
  phaseLine: string;
  weightTag: { tone: Tone; text: string };
  /** The saved recommendation as displayed, or null. */
  advisory: PollAdvisoryInput | null;
  recommendedLabel: string | null;
  recommendedKey: string | null;
  /** A decision is recorded: the Outcome box renders before the body. */
  recorded: boolean;
  decisionLine: string;
  showApproved: boolean;
  approvedOption: ProposalApprovedOptionDisplay | null;
  next: { text: string; href: string | null; label: string | null };
  anchors: ProposalAnchor[];
  options: ProposalOptionDisplay[];
  tallies: ProposalTallyDisplay[];
  outcome: ProposalOutcomeDisplay;
  totalVotes: number;
  totalWeight: number;
  equalBallots: boolean;
  viewerBallot: string | null;
  viewerBallotLabel: string | null;
  standing: PollStandingState;
  policy: PollWeightPolicy;
  cap: number;
  canEditAnalysis: boolean;
  canMaintain: boolean;
  votingCanOpen: boolean;
  canConvert: boolean;
  decisionOpen: boolean;
  decisionNote: string;
  votingMembersNow: number;
  /** The frozen plan as the established display DTO, or null when no publication is linked. */
  plan: TaskPlanDisplay | null;
  publicationOptionLabel: string | null;
  publicationOptionKey: string | null;
  publicationBoxText: string | null;
  longTaskList: boolean;
  rules: {
    legacyNoRoster: boolean;
    voteOpenedAt: number | null;
    /** Frozen entries, display fields only, in saved order (the count and the standing use these). */
    snapshot: PollVoterEntryDisplay[];
    /** Rows in the server-computed print order with names resolved, and the frozen-at text already formatted. */
    roster: PollRosterDisplay;
    eligibleRoleLabels: string[];
  };
  channels: ProposalChannelDisplay[];
}

function displayEstimate(estimate: BackendEstimate): BackendEstimate {
  return { min: estimate.min, max: estimate.max, basis: estimate.basis, provenance: estimate.provenance };
}

/** One option, field by field. Estimates keep their saved absence value (null or undefined) as is. */
export function displayProposalOption(option: BackendOption): ProposalOptionDisplay {
  return {
    id: option.id,
    key: option.key,
    label: option.label,
    explanation: option.explanation,
    sortOrder: option.sortOrder,
    estimatedTokens: option.estimatedTokens == null ? option.estimatedTokens : displayEstimate(option.estimatedTokens),
    estimatedDeveloperMinutes:
      option.estimatedDeveloperMinutes == null
        ? option.estimatedDeveloperMinutes
        : displayEstimate(option.estimatedDeveloperMinutes),
    risks: [...option.risks],
  };
}

export function displayProposalTally(tally: BackendTally): ProposalTallyDisplay {
  return { optionKey: tally.optionKey, ballots: tally.ballots, weight: tally.weight };
}

/** Kind, leading keys and weight only; the union's members all carry these three fields. */
export function displayProposalOutcome(outcome: BackendOutcome): ProposalOutcomeDisplay {
  return { kind: outcome.kind, optionKeys: [...outcome.optionKeys], weight: outcome.weight } as ProposalOutcomeDisplay;
}

/** The saved weight policy as the rules table and the standing line read it. */
export function displayPollPolicy(policy: PollWeightPolicy): PollWeightPolicy {
  const roleWeights = {} as PollWeightPolicy['roleWeights'];
  for (const role of POLICY_ROLES) {
    const weight = policy.roleWeights[role as ProjectRole];
    if (weight !== undefined) roleWeights[role as ProjectRole] = weight;
  }
  return {
    baseWeight: policy.baseWeight,
    roleWeights,
    roleWeightCap: policy.roleWeightCap,
    tenureUnitDays: policy.tenureUnitDays,
    tenureWeightPerUnit: policy.tenureWeightPerUnit,
    tenureWeightCap: policy.tenureWeightCap,
    contributionWeightPerUnit: policy.contributionWeightPerUnit,
    contributionWeightCap: policy.contributionWeightCap,
    totalWeightCap: policy.totalWeightCap,
  };
}

/**
 * One frozen roster entry: the identity the roster prints and its recorded
 * weights. The backend entry carries more (membership date, capture time,
 * contribution fields); none of that is displayed, so none of it is copied.
 */
export function displayVoterSnapshot(entry: BackendVoterEntry): PollVoterEntryDisplay {
  return {
    userId: entry.userId,
    role: entry.role,
    roleWeight: entry.roleWeight,
    tenureWeight: entry.tenureWeight,
    totalWeight: entry.totalWeight,
  };
}

export function displayPollAdvisory(advisory: PollAdvisoryInput): PollAdvisoryInput {
  return {
    recommendedOptionKey: advisory.recommendedOptionKey,
    explanation: advisory.explanation,
    source: advisory.source,
    model: advisory.model,
    provenance: advisory.provenance,
  };
}

/**
 * The roster as it prints: rows in the server's order (the presenter's own
 * comparator, run once here) with names resolved for roster entries only, and
 * the frozen-at moment formatted by the server. Nobody else's name leaves the
 * server, and the browser neither sorts nor formats.
 */
export function displayPollRoster(input: {
  ordered: readonly PollVoterEntryDisplay[];
  names: ReadonlyMap<string, string>;
  frozenAt: string | null;
}): PollRosterDisplay {
  return {
    frozenAt: input.frozenAt,
    rows: input.ordered.map((entry) => ({
      userId: entry.userId,
      role: entry.role,
      roleWeight: entry.roleWeight,
      tenureWeight: entry.tenureWeight,
      totalWeight: entry.totalWeight,
      name: input.names.get(entry.userId) ?? null,
    })),
  };
}
