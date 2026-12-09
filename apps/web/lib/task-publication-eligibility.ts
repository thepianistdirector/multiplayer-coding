/** One rule for the corrected-draft link and the revise page; the server enforces the same in requireCorrectionSource. */
export function canCreateCorrectedDraft(publication: { status: string; review: { status: string } }): boolean {
  return (
    (publication.status === 'SUBMITTED' || publication.status === 'WITHDRAWN') &&
    publication.review.status === 'CHANGES_REQUESTED'
  );
}

/** Mirrors the server rule: a submission whose review requested changes or failed, or a rejected plan. */
export function canWithdrawSubmission(publication: { status: string; review: { status: string } }): boolean {
  return (
    (publication.status === 'SUBMITTED' &&
      (publication.review.status === 'CHANGES_REQUESTED' || publication.review.status === 'FAILED')) ||
    publication.status === 'REJECTED'
  );
}
