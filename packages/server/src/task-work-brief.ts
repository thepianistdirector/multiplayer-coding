import type { Project, Task } from './models.js';
import type { TaskPublicationSummary } from './task-publication-types.js';

export interface TaskWorkBrief {
  filename: string;
  markdown: string;
}

/** Current project metadata, deliberately separate from the immutable task revision. */
export interface TaskWorkBriefRepository {
  id: string;
  projectId: string;
  fullName: string;
  htmlUrl: string;
}

function filenamePart(value: string, fallback: string): string {
  const safe = value
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return safe || fallback;
}

function fenced(value: string, language = 'text'): string {
  const longest = Math.max(0, ...[...value.matchAll(/`+/g)].map((match) => match[0].length));
  const marker = '`'.repeat(Math.max(3, longest + 1));
  return `${marker}${language}\n${value}\n${marker}`;
}

function savedValue(value: string | null): string {
  return value === null ? 'Not configured.' : fenced(value);
}

function savedList(values: readonly string[], language = 'text'): string {
  if (values.length === 0) return 'None saved.';
  return values
    .map((value, index) => `### ${index + 1}\n\n${fenced(value, language)}`)
    .join('\n\n');
}

function acceptanceCriteria(values: readonly string[]): string {
  if (values.length === 0) return 'None saved.';
  return values
    .map((value, index) => `### Criterion ${index + 1}\n\n${fenced(value, 'markdown')}`)
    .join('\n\n');
}

export function createTaskWorkBrief(project: Project, task: Task, claimantDisplayName?: string, publication?: TaskPublicationSummary, repository?: TaskWorkBriefRepository | null): TaskWorkBrief {
  const fields = task.fields;
  const connection = repository?.projectId === project.id ? repository : null;
  const requirement = task.modelRequirement;
  const reviewLabel = publication?.reviewEvidenceKind === 'fixture'
    ? `fixture ${publication.reviewStatus} (not actual provider evidence)`
    : publication?.reviewStatus ?? 'not submitted for review';
  const models = requirement?.allowed.map((option) =>
    `- ${option.provider} / ${option.model}${option.minEffort ? ` · minimum effort ${option.minEffort}` : ''}`,
  ).join('\n');
  const efforts = [...new Set(requirement?.allowed.flatMap((option) => option.minEffort ? [option.minEffort] : []) ?? [])];
  const markdown = [
    '# Saved task work brief',
    '',
    '> This brief contains saved work instructions. It does not reserve or claim the task, start an agent, verify a model, report token usage, prove completed checks, or establish a merged contribution.',
    '',
    '## Project',
    '',
    '### Project ID',
    '',
    fenced(project.id),
    '',
    '### Project slug',
    '',
    fenced(project.slug),
    '',
    '### Project name',
    '',
    fenced(project.name),
    '',
    '## Task',
    '',
    '### Task ID',
    '',
    fenced(task.id),
    '',
    '### Title',
    '',
    fenced(task.title),
    '',
    '### Status',
    '',
    fenced(task.status),
    '',
    ...(task.supersession ? [
      '### Planning supersession', '',
      'Superseded, not completed. The original legacy instructions below remain unreviewed. This planning closure is not proof that execution adapters prevent future execution.', '',
      'Replacement plan:', '', fenced(task.supersession.replacementPlanTitle), '',
      'Replacement poll: /p/' + project.slug + '/proposals/' + task.supersession.replacementProposalId, '',
      'Replacement publication: ' + task.supersession.replacementPublicationId, '',
      'Replacement snapshot hash: ' + task.supersession.replacementSnapshotHash, '',
      'Recorded by ' + task.supersession.createdBy + ' at ' + new Date(task.supersession.createdAt).toISOString(), '',
      fenced(task.supersession.reason), '',
    ] : []),
    '### Claimed by',
    '',
    task.claim ? fenced(`${claimantDisplayName ?? task.claim.userId} since ${new Date(task.claim.claimedAt).toISOString()}`) : 'Not claimed.',
    '',
    '### Saved revision',
    '',
    fenced(String(task.revision)),
    '',
    '### Publication',
    '',
    publication?.state === 'PUBLISHED'
      ? 'Published after a textual task-plan review and approval of the linked poll option. This does not verify implementation or completed checks.'
      : publication?.state === 'LEGACY_UNREVIEWED'
        ? 'Legacy task — no Tanduna prepublication review is recorded.'
        : `Maintainer draft — ${reviewLabel}. Not published to collaborators.`,
    '',
    ...(publication?.snapshotHash ? ['### Publication content hash', '', fenced(publication.snapshotHash), ''] : []),
    ...(publication?.roadmapPosition ? ['### Roadmap position', '', String(publication.roadmapPosition), ''] : []),
    '### Wave',
    '',
    publication?.wave ? fenced(`${publication.wave.position}. ${publication.wave.name}`) : 'Unassigned.',
    '',
    '### Prerequisites',
    '',
    publication?.dependsOnTaskIds.length ? savedList(publication.dependsOnTaskIds) : 'Not configured.',
    '',
    '### Required model',
    '',
    models ? `${fenced(models)}${requirement?.note ? `\n\n${fenced(requirement.note)}` : ''}` : 'Not configured.',
    '',
    '### Required effort',
    '',
    efforts.length ? efforts.join(', ') : 'Not configured.',
    '',
    '## Objective',
    '',
    fenced(fields.goal, 'markdown'),
    '',
    '## Work instructions',
    '',
    fenced(fields.body, 'markdown'),
    '',
    '## Acceptance criteria',
    '',
    acceptanceCriteria(fields.acceptanceCriteria),
    '',
    '## Repository reference',
    '',
    '### Repository ID',
    '',
    savedValue(fields.repositoryId),
    '',
    '### Repository location',
    '',
    connection
      ? 'See current project repository context below. A repository location is not frozen in this task revision.'
      : 'Not configured. Obtain the repository location from the project maintainer before starting work.',
    '',
    '### Base commit',
    '',
    savedValue(fields.baseSha),
    '',
    ...(connection ? [
      '## Current project repository context',
      '',
      'This saved project connection is current context outside any approved immutable task revision and its publication content hash. It may change independently and does not prove a checked-out repository, branch, or commit.',
      '',
      fields.repositoryId === null
        ? 'No repository ID is saved in this task revision. This connection does not assign a repository to the task.'
        : fields.repositoryId === connection.id
          ? 'The saved task repository ID matches this connection record. The current location was not frozen or approved with the task revision.'
          : 'The saved task repository ID differs from this connection. Confirm the intended task repository with the maintainer.',
      '',
      '### Current connection ID',
      '',
      fenced(connection.id),
      '',
      '### Current repository name',
      '',
      fenced(connection.fullName),
      '',
      '### Current repository location',
      '',
      fenced(connection.htmlUrl),
      '',
    ] : []),
    '## Allowed work paths',
    '',
    savedList(fields.allowedPaths),
    '',
    '## Excluded work paths',
    '',
    savedList(fields.prohibitedPaths),
    '',
    '## Required validation commands',
    '',
    savedList(fields.requiredCommands, 'sh'),
    '',
    '## Expected artifact',
    '',
    savedValue(fields.expectedArtifactType),
    '',
  ].join('\n');

  return {
    filename: `${filenamePart(project.slug, 'project')}-${filenamePart(task.id, 'task')}-work-brief.md`,
    markdown,
  };
}
