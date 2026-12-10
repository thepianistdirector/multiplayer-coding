import { defaultGauntletSettings, gauntletBudget, raisedBudgetReason, type GauntletSettings } from '@multiplayer/domain';
import type { Project, Task } from './models.js';
import type { TaskPublicationSummary } from './task-publication-types.js';
import type { TaskPlanningRequirements, TaskPlanningSourceEvidence } from './task-planning-requirements.js';

export interface TaskWorkBrief {
  filename: string;
  markdown: string;
  /** Present only for saved structured requirements; no new fields are added to legacy briefs. */
  planning?: {
    requirements: TaskPlanningRequirements;
    sourceEvidence: TaskPlanningSourceEvidence | null;
  };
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

function sizeBudgetLine(settings: GauntletSettings | null): string {
  const resolved = settings ?? defaultGauntletSettings();
  const reason = raisedBudgetReason(resolved);
  const origin = reason ? `raised in plan review above size ${resolved.sizeClass}: ${reason}` : resolved.maxChangedLines === null ? `size ${resolved.sizeClass}` : 'set by a maintainer';
  return `${gauntletBudget(resolved)} changed lines (${origin}). Lockfiles and generated files do not count.`;
}

export function createTaskWorkBrief(project: Project, task: Task, claimantDisplayName?: string, publication?: TaskPublicationSummary, repository?: TaskWorkBriefRepository | null, reviewedHash: string | null = null, gauntletSettings: GauntletSettings | null = null): TaskWorkBrief {
  const fields = task.fields;
  const planning: TaskWorkBrief['planning'] = task.planningRequirements == null ? undefined : {
    requirements: structuredClone(task.planningRequirements),
    sourceEvidence: structuredClone(task.planningSourceEvidence ?? null),
  };
  const connection = repository?.projectId === project.id ? repository : null;
  const requirement = task.modelRequirement;
  const reviewLabel = publication?.reviewEvidenceKind === 'fixture'
    ? `fixture ${publication.reviewStatus} (not actual provider evidence)`
    : publication?.reviewEvidenceKind === 'maintainer_agent'
      ? `${publication.reviewStatus} by the submitting maintainer's own agent (self-review, not observed by Tanduna)`
      : publication?.reviewStatus ?? 'not submitted for review';
  const models = requirement?.allowed.map((option) =>
    `- ${option.provider} / ${option.model}${option.minEffort ? ` · minimum effort ${option.minEffort}` : ''}`,
  ).join('\n');
  const efforts = [...new Set(requirement?.allowed.flatMap((option) => option.minEffort ? [option.minEffort] : []) ?? [])];
  const markdown = [
    '# Quest work brief',
    '',
    '> This brief contains saved work instructions. It does not reserve or claim the quest, start an agent, verify a model, report token usage, prove completed checks, or establish a merged contribution.',
    '',
    '## Allowed work paths',
    '',
    savedList(fields.allowedPaths),
    '',
    '## Excluded work paths',
    '',
    savedList(fields.prohibitedPaths),
    '',
    '## Size budget',
    '',
    sizeBudgetLine(gauntletSettings),
    '',
    'Size honestly. Going over the budget never bounces the pull request: the Gauntlet reports it to the reviewer. When you go over, add a `## Size justification` section to the description: why the extra lines are needed for this quest, and what could not be split. The reviewer checks it against the quest\'s goal. Do not split work only to fit the budget.',
    '',
    '## Proof commands',
    '',
    savedList(fields.requiredCommands, 'sh'),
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
    '## Quest',
    '',
    '### Quest ID',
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
    ...(task.supersession?.kind === 'closed' ? [
      '### Closed by a maintainer', '',
      'Closed, not completed. Nobody can claim it. The original instructions below are kept as history.', '',
      'Recorded by ' + task.supersession.createdBy + ' at ' + new Date(task.supersession.createdAt).toISOString(), '',
      fenced(task.supersession.reason), '',
    ] : task.supersession ? [
      '### Planning supersession', '',
      'Superseded, not completed. The original instructions below are kept as history; the Publication section says whether they were reviewed. This planning closure is not proof that execution adapters prevent future execution.', '',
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
    ...(publication?.state === 'PUBLISHED' && reviewedHash !== null && reviewedHash !== task.revisionHash
      ? [`Edited after review: the reviewed plan record holds revision hash ${reviewedHash}; these instructions have revision hash ${task.revisionHash}, edited by a maintainer before anyone claimed the quest.`, '']
      : []),
    '### Publication',
    '',
    publication?.state === 'PUBLISHED'
      ? publication.publicationId === null
        ? 'Published by a maintainer.'
        : 'Published after a textual task-plan review and approval of the linked poll option. This does not verify implementation or completed checks.'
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
    planning
      ? 'See saved structured planning requirements and host source observations below. An absent observation is not a verified repository location.'
      : connection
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
    '## Expected artifact',
    '',
    savedValue(fields.expectedArtifactType),
    '',
    '## Opening the pull request',
    '',
    'Before a maintainer reads it, the Tanduna Gauntlet checks the pull request against this quest and reports a check run on it. It bounces a pull request that:',
    '',
    `- does not name this quest: push branch \`quest/${task.id}\` (a suffix such as \`quest/${task.id}-short-name\` is fine) or add the line \`Quest: ${task.id}\` to the description;`,
    '- is not opened by the GitHub account linked on Tanduna to the person holding the claim (link it in Profile settings, `/app/settings/profile`);',
    '- changes any path outside the allowed work paths, or any excluded path;',
    "- fails the repository's own CI.",
    '',
    'The Gauntlet never merges and never runs code. A pull request that passes still needs a maintainer review.',
    '',
    ...(planning ? [
      '## Saved structured planning requirements',
      '',
      'The JSON below preserves the current saved repository connection, branch and full base commit; preferred (recommended), fallback and permitted models with effort; deliverable; automated and manual testing instructions; ordered maintainer acceptance workflow; and pinned skill download links. JSON escapes preserve embedded line endings and exact saved text when decoded.',
      '',
      'These fields are included in new V3 textual review snapshots. This brief exports the saved task and does not create or approve a review, attest an executed model, report completed checks, or establish execution readiness.',
      '',
      fenced(JSON.stringify(planning.requirements, null, 2), 'json'),
      '',
      '### Saved host source observations',
      '',
      'Observation timestamps are the saved host-supplied values, not a fresh source check or proof of completed testing. Missing observations remain missing.',
      '',
      fenced(JSON.stringify(planning.sourceEvidence, null, 2), 'json'),
      '',
    ] : []),
  ].join('\n');

  return {
    filename: `${filenamePart(project.slug, 'project')}-${filenamePart(task.id, 'task')}-work-brief.md`,
    markdown,
    ...(planning ? { planning } : {}),
  };
}
