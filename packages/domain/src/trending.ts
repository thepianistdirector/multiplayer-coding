export interface TrendingInputs {
  uniqueActiveContributors: number;
  acceptedContributions: number;
  releaseActivity: number;
  proposalParticipation: number;
  meaningfulFollows: number;
  buildRoomViewers: number;
  ageHours: number;
}

export function computeTrendingScore(input: TrendingInputs): number {
  const recency = Math.exp(-input.ageHours / 168);
  const raw =
    Math.min(input.uniqueActiveContributors, 50) * 4 +
    Math.min(input.acceptedContributions, 40) * 8 +
    Math.min(input.releaseActivity, 10) * 10 +
    Math.min(input.proposalParticipation, 30) * 2 +
    Math.min(input.meaningfulFollows, 200) * 0.5 +
    Math.min(input.buildRoomViewers, 80) * 1;
  return Math.round(raw * recency * 100) / 100;
}
