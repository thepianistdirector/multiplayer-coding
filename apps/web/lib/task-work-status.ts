/** Display metadata only; this helper does not authorize claims or execution. */
export interface TaskWorkPublication {
  state: 'DRAFT' | 'SUBMITTED' | 'PUBLISHED' | 'LEGACY_UNREVIEWED';
  publicationId: string | null;
  snapshotHash: string | null;
  reviewStatus: 'PENDING' | 'RUNNING' | 'PASSED' | 'CHANGES_REQUESTED' | 'FAILED' | null;
  reviewEvidenceKind: 'provider' | 'maintainer_agent' | 'fixture' | null;
}

/** The same saved status can be ready or waiting on another quest. */
export function listedQuestStatus(status: string, available: boolean): string {
  return !available && (status === 'READY' || status === 'BACKLOG') ? 'WAITING' : status;
}

/** Publication state takes precedence over an open task's saved work status. */
export function taskWorkStatus(status: string, publication?: TaskWorkPublication | null): string {
  if (status === 'DONE' || status === 'CANCELLED') return status;
  if (publication?.state === 'DRAFT') return 'DRAFT';
  if (publication?.state !== 'SUBMITTED') return status;
  if (publication.reviewStatus === 'RUNNING') return 'REVIEW_RUNNING';
  if (publication.reviewStatus === 'CHANGES_REQUESTED') return 'CHANGES_REQUESTED';
  if (publication.reviewStatus === 'FAILED') return 'REVIEW_FAILED';
  if (
    publication.reviewStatus === 'PASSED' &&
    (publication.reviewEvidenceKind === 'provider' || publication.reviewEvidenceKind === 'maintainer_agent') &&
    publication.publicationId &&
    publication.snapshotHash
  ) return 'AWAITING_APPROVAL';
  return 'AWAITING_REVIEW';
}
