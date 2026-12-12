import type { TaskPrerequisite } from '../../lib/task-prerequisites';
import { TaskPrerequisites } from './TaskPrerequisites';
import { plural } from './labels';
import { waveLabel } from '../../lib/wave-label';

export interface TaskPublicationStatusData {
  wave?: { id: string; name: string; position: number } | null;
  state: 'LEGACY_UNREVIEWED' | 'DRAFT' | 'SUBMITTED' | 'PUBLISHED';
  publicationId: string | null;
  reviewStatus: 'PENDING' | 'RUNNING' | 'PASSED' | 'CHANGES_REQUESTED' | 'FAILED' | null;
  reviewEvidenceKind: 'provider' | 'maintainer_agent' | 'fixture' | null;
  snapshotHash: string | null;
  roadmapPosition: number | null;
  dependsOnTaskIds: readonly string[];
  reviewedDependsOnTaskIds?: readonly string[];
  planAdjusted?: boolean;
}

export function hasPublishedProviderReview(value?: TaskPublicationStatusData | null): boolean {
  return Boolean(
    value?.state === 'PUBLISHED' &&
    value.publicationId &&
    value.snapshotHash &&
    value.reviewStatus === 'PASSED' &&
    (value.reviewEvidenceKind === 'provider' || value.reviewEvidenceKind === 'maintainer_agent'),
  );
}

/** The one or two words that describe where a task stands in review. */
export function publicationLabel(publication?: TaskPublicationStatusData | null): string | null {
  if (!publication) return null;
  if (hasPublishedProviderReview(publication))
    return publication.reviewEvidenceKind === 'maintainer_agent' ? 'Self-reviewed' : 'Reviewed';
  if (publication.state === 'LEGACY_UNREVIEWED') return 'Unreviewed';
  if (publication.reviewEvidenceKind === 'fixture') return 'Fixture review';
  switch (publication.reviewStatus) {
    case 'RUNNING':
      return 'Review running';
    case 'CHANGES_REQUESTED':
      return publication.reviewEvidenceKind === 'maintainer_agent' ? 'Self-review requested changes' : 'Changes requested';
    case 'FAILED':
      return 'Review failed';
    case 'PASSED':
      return publication.publicationId && publication.snapshotHash
        ? publication.reviewEvidenceKind === 'provider'
          ? 'Review passed'
          : publication.reviewEvidenceKind === 'maintainer_agent'
            ? 'Self-review passed'
            : 'Review unconfirmed'
        : 'Review unconfirmed';
    case 'PENDING':
      return 'Review pending';
    default:
      return publication.state === 'DRAFT' ? 'Draft' : null;
  }
}

/**
 * One line of facts under a task title: review state, wave, prerequisites. On a
 * task page (where `taskHrefBase` is given) the prerequisites are listed with
 * their links and the frozen snapshot is available behind a disclosure.
 */
export function TaskPublicationStatus({
  publication, prerequisites, taskHrefBase, draftLabel = true,
}: {
  publication?: TaskPublicationStatusData | null;
  prerequisites?: readonly TaskPrerequisite[];
  taskHrefBase?: string;
  /** False where the page already says the task is a draft (the task header). */
  draftLabel?: boolean;
}) {
  if (!publication) return null;
  const named = publicationLabel(publication);
  const label = !draftLabel && named === 'Draft' ? null : named;
  const wave = publication.wave && (publication.snapshotHash || publication.planAdjusted) ? waveLabel(publication.wave.position, publication.wave.name) : null;
  const reviewed = publication.reviewedDependsOnTaskIds ?? publication.dependsOnTaskIds;
  const deps = publication.dependsOnTaskIds.length;
  const listed = deps > 0 && prerequisites && taskHrefBase;
  if (!label && !wave && deps === 0 && !(publication.snapshotHash && taskHrefBase)) return null;
  return (
    <div className="min-w-0 space-y-2 break-words text-sm">
      {label || wave || (deps > 0 && !listed) ? (
        <p className="td-row-facts">
          {label ? <span>{label}</span> : null}
          {wave ? <span>{wave}</span> : null}
          {deps > 0 && !listed ? <span>{plural(deps, 'prerequisite')}</span> : null}
        </p>
      ) : null}
      {listed ? (
        <TaskPrerequisites taskIds={publication.dependsOnTaskIds} prerequisites={prerequisites} taskHrefBase={taskHrefBase} />
      ) : null}
      {publication.snapshotHash && taskHrefBase ? (
        <details>
          <summary className="cursor-pointer">Review record</summary>
          <div className="mt-2 space-y-1">
            <code className="block break-all text-[12px]">{publication.snapshotHash}</code>
            {publication.roadmapPosition !== null ? <p>Roadmap position: {publication.roadmapPosition}</p> : null}
            {publication.planAdjusted ? <p>The wave and prerequisites on this page reflect the current plan.</p> : null}
            {reviewed.length > 0 ? <p className="break-all">{publication.planAdjusted ? 'Original prerequisites' : 'Depends on'}: {reviewed.join(', ')}</p> : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
