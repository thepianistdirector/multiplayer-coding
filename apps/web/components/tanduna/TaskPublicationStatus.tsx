import type { TaskPrerequisite } from '../../lib/task-prerequisites';
import { TaskPrerequisites } from './TaskPrerequisites';

export interface TaskPublicationStatusData {
  wave?: { id: string; name: string; position: number } | null;
  state: 'LEGACY_UNREVIEWED' | 'DRAFT' | 'SUBMITTED' | 'PUBLISHED';
  publicationId: string | null;
  reviewStatus: 'PENDING' | 'RUNNING' | 'PASSED' | 'CHANGES_REQUESTED' | 'FAILED' | null;
  reviewEvidenceKind: 'provider' | 'fixture' | null;
  snapshotHash: string | null;
  roadmapPosition: number | null;
  dependsOnTaskIds: readonly string[];
}

export function hasPublishedProviderReview(value?: TaskPublicationStatusData | null): boolean {
  return Boolean(
    value?.state === 'PUBLISHED' &&
    value.publicationId &&
    value.snapshotHash &&
    value.reviewStatus === 'PASSED' &&
    value.reviewEvidenceKind === 'provider',
  );
}

export function TaskPublicationStatus({
  publication, prerequisites, taskHrefBase,
}: {
  publication?: TaskPublicationStatusData | null;
  prerequisites?: readonly TaskPrerequisite[];
  taskHrefBase?: string;
}) {
  const reviewed = hasPublishedProviderReview(publication);
  const label = reviewed
    ? 'Reviewed by Tanduna'
    : publication?.state === 'LEGACY_UNREVIEWED'
      ? 'Legacy task · Unreviewed'
      : publication?.reviewEvidenceKind === 'fixture'
        ? 'Fixture review only'
        : publication?.reviewStatus === 'RUNNING'
          ? 'Review running'
          : publication?.reviewStatus === 'CHANGES_REQUESTED'
            ? 'Review requested changes'
            : publication?.reviewStatus === 'FAILED'
              ? 'Review failed'
              : publication?.reviewStatus === 'PASSED'
                ? publication.reviewEvidenceKind === 'provider' &&
                  publication.publicationId &&
                  publication.snapshotHash
                  ? 'Review passed · Awaiting publication'
                  : 'Review evidence not confirmed'
                : publication?.state === 'DRAFT'
                  ? 'Draft · Unreviewed'
                  : publication?.reviewStatus === 'PENDING'
                    ? 'Review pending'
                    : 'Review not recorded';
  return (
    <div className="min-w-0 space-y-2 break-words text-sm">
      <p className="font-medium">{label}</p>
      {reviewed ? (
        <p className="td-muted">
          The published task instructions passed a provider review. This does not verify code
          execution or accepted work.
        </p>
      ) : null}
      {publication?.state === 'LEGACY_UNREVIEWED' ? (
        <p className="td-muted">
          This task predates the publication review flow. No Tanduna review is recorded.
        </p>
      ) : null}
      {publication?.reviewEvidenceKind === 'fixture' ? (
        <p className="td-muted">
          A test fixture is not a provider review and cannot approve publication.
        </p>
      ) : null}
      {publication?.wave && publication.snapshotHash ? <p>Wave {publication.wave.position}: {publication.wave.name}</p> : publication?.state === 'LEGACY_UNREVIEWED' || publication?.snapshotHash ? <p className="td-muted">Unassigned — no wave was recorded.</p> : null}
      {publication?.dependsOnTaskIds.length ? prerequisites && taskHrefBase ? (
        <TaskPrerequisites taskIds={publication.dependsOnTaskIds} prerequisites={prerequisites} taskHrefBase={taskHrefBase} />
      ) : <p className="td-muted">{publication.dependsOnTaskIds.length} prerequisite{publication.dependsOnTaskIds.length === 1 ? '' : 's'} recorded. Open the task to check recorded statuses before starting.</p> : null}
      {publication?.snapshotHash ? (
        <details>
          <summary className="cursor-pointer">Publication review record</summary>
          <div className="mt-2 space-y-1">
            <p>Snapshot hash identifies the frozen task set submitted for review.</p>
            <code className="block break-all text-xs">{publication.snapshotHash}</code>
            {publication.roadmapPosition !== null ? (
              <p>Roadmap position: {publication.roadmapPosition}</p>
            ) : null}
            {publication.dependsOnTaskIds.length ? (
              <p className="break-all">Depends on: {publication.dependsOnTaskIds.join(', ')}</p>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
