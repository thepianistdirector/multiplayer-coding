import type { AppContract, GauntletPullView } from '@multiplayer/server';
import { publicProfilePath } from './profile-form';

type LinkedPull = Pick<GauntletPullView, 'number' | 'pullState' | 'htmlUrl' | 'authorLogin' | 'headSha'>;
export type MergeOutcome = {
  number: number;
  href: string;
  author: string | null;
  head: string | null;
  record: { href: string; mergedAt: number } | null;
};

/**
 * A claim by itself is neither authorship nor credit. Name a single merged PR only when
 * the aggregate and visible rows agree and the quest's repository still matches.
 * The profile is an optional, independently public source for the time of the merge.
 */
export async function questOutcome({
  app, done, projectSlug, taskId, repository, merged, pulls, claimant, publicProject, published,
}: {
  app: Pick<AppContract, 'getPublicQuestRecords'>;
  done: boolean;
  projectSlug: string;
  taskId: string;
  repository: { fullName: string; htmlUrl: string } | null;
  merged: number;
  pulls: readonly LinkedPull[];
  claimant: string | null;
  publicProject: boolean;
  published: boolean;
}): Promise<MergeOutcome | null> {
  if (!done || merged !== 1 || !repository) return null;
  const matches = pulls.filter((pr) => pr.pullState === 'merged');
  const pr = matches[0];
  if (matches.length !== 1 || !pr || !Number.isSafeInteger(pr.number) || pr.number < 1) return null;
  const repoUrl = `https://github.com/${repository.fullName}`;
  if (repository.htmlUrl !== repoUrl || pr.htmlUrl !== `${repoUrl}/pull/${pr.number}`) return null;

  const outcome: MergeOutcome = {
    number: pr.number,
    href: pr.htmlUrl,
    author: pr.authorLogin?.trim() || null,
    head: /^[\da-f]{40}$/i.test(pr.headSha) ? pr.headSha : null,
    record: null,
  };
  if (!claimant || !publicProject || !published) return outcome;

  // The public Record is capped. A missing match says nothing about whether credit was earned.
  try {
    const records = await app.getPublicQuestRecords(claimant);
    const record = records.find((r) => r.taskId === taskId && r.projectSlug === projectSlug &&
      r.pullNumber === pr.number && r.htmlUrl === pr.htmlUrl);
    if (record && Number.isSafeInteger(record.mergedAt) && record.mergedAt > 0 && Number.isFinite(new Date(record.mergedAt).getTime())) {
      outcome.record = { href: `${publicProfilePath(claimant)}#record-title`, mergedAt: record.mergedAt };
    }
  } catch {
    // The independently confirmed PR stays available when the public profile cannot be read.
  }
  return outcome;
}
