/** How long a passed pull request has waited, in the largest whole unit. */
export function waitedFor(passedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - passedAt) / 60_000));
  if (minutes < 60) return minutes <= 1 ? 'under a minute' : `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
}

/** GitHub's Files changed tab, where a review starts. */
export function reviewHref(htmlUrl: string): string {
  return `${htmlUrl.replace(/\/+$/, '')}/files`;
}
