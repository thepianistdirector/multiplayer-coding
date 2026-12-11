import { defaultGauntletSettings, gauntletBudget, questBranch, raisedBudgetReason, type GauntletSettings } from '@multiplayer/domain';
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

function savedList(values: readonly string[], language = 'text'): string {
  return values.length === 0 ? 'None saved.' : fenced(values.join('\n'), language);
}

function acceptanceCriteria(values: readonly string[]): string {
  if (values.length === 0) return 'None saved.';
  return values.map((value, index) => `**${index + 1}.**\n\n${fenced(value, 'markdown')}`).join('\n\n');
}

function sizeBudget(settings: GauntletSettings | null): string[] {
  const resolved = settings ?? defaultGauntletSettings();
  const reason = raisedBudgetReason(resolved);
  const origin = reason ? `raised in plan review above size ${resolved.sizeClass}` : resolved.maxChangedLines === null ? `size ${resolved.sizeClass}` : 'set by a maintainer';
  return [
    `${gauntletBudget(resolved)} changed lines (${origin}). Lockfiles and generated files do not count. Going over never bounces the pull request: add a \`## Size justification\` section to the description saying why the quest needs it.`,
    ...(reason ? ['', 'Why it was raised:', '', fenced(reason)] : []),
  ];
}

export function createTaskWorkBrief(project: Project, task: Task, claimantDisplayName?: string, publication?: TaskPublicationSummary, repository?: TaskWorkBriefRepository | null, reviewedHash: string | null = null, gauntletSettings: GauntletSettings | null = null): TaskWorkBrief {
  const fields = task.fields;
  const planning: TaskWorkBrief['planning'] = task.planningRequirements == null ? undefined : {
    requirements: structuredClone(task.planningRequirements),
    sourceEvidence: structuredClone(task.planningSourceEvidence ?? null),
  };
  const connection = repository?.projectId === project.id ? repository : null;
  const requirement = task.modelRequirement;
  const models = requirement?.allowed.map((option) =>
    `- ${option.provider} / ${option.model}${option.minEffort ? ` · minimum effort ${option.minEffort}` : ''}`,
  ).join('\n');
  // The server treats a quest with no publication entry as unpublished.
  const draft = publication?.state !== 'PUBLISHED' && publication?.state !== 'LEGACY_UNREVIEWED';
  const markdown = [
    '# Quest work brief',
    '',
    fenced(task.title),
    '',
    `Quest ID \`${task.id}\` · ${task.status} · revision ${task.revision}`,
    '',
    'Project:',
    '',
    fenced(project.slug),
    '',
    ...(task.claim ? ['Claimed by:', '', fenced(`${claimantDisplayName ?? task.claim.userId} since ${new Date(task.claim.claimedAt).toISOString()}`)] : ['Not claimed.']),
    '',
    ...(draft ? ['Draft: a maintainer has not published this quest, so it cannot be claimed yet.', ''] : []),
    ...(publication?.state === 'PUBLISHED' && reviewedHash !== null && reviewedHash !== task.revisionHash
      ? ['A maintainer edited these instructions after the plan they came from was reviewed.', '']
      : []),
    ...(task.supersession?.kind === 'closed' ? [
      '## Closed by a maintainer', '',
      'Closed, not completed. Nobody can claim it. The instructions below are kept as history.', '',
      'Recorded by ' + task.supersession.createdBy + ' at ' + new Date(task.supersession.createdAt).toISOString(), '',
      fenced(task.supersession.reason), '',
    ] : task.supersession ? [
      '## Superseded', '',
      'Superseded, not completed. Do not work on it; the instructions below are kept as history.', '',
      'Replaced by the plan:', '', fenced(task.supersession.replacementPlanTitle), '',
      'Recorded by ' + task.supersession.createdBy + ' at ' + new Date(task.supersession.createdAt).toISOString(), '',
      fenced(task.supersession.reason), '',
    ] : []),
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
    ...sizeBudget(gauntletSettings),
    '',
    '## Proof commands',
    '',
    savedList(fields.requiredCommands, 'sh'),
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
    ...(fields.expectedArtifactType && fields.expectedArtifactType !== 'pull_request' ? ['## Expected artifact', '', fenced(fields.expectedArtifactType), ''] : []),
    ...(publication?.wave ? ['## Wave', '', fenced(`${publication.wave.position}. ${publication.wave.name}`), ''] : []),
    ...(publication?.dependsOnTaskIds.length ? ['## Prerequisites', '', 'These quests must be done or closed before you can claim this one:', '', savedList(publication.dependsOnTaskIds), ''] : []),
    ...(models ? ['## Required model', '', fenced(models), '', ...(requirement?.note ? [fenced(requirement.note), ''] : [])] : []),
    '## Opening the pull request',
    '',
    ...(connection ? ['Repository:', '', fenced(connection.htmlUrl), ''] : planning ? [] : ['No repository is connected. Ask the maintainer where the code lives before you start.', '']),
    ...(connection && fields.repositoryId !== connection.id
      ? ['This quest is not linked to this repository, so the Gauntlet would bounce your pull request. Ask a maintainer to link it before you start.', '']
      : []),
    ...(fields.baseSha ? ['Base commit:', '', fenced(fields.baseSha), ''] : []),
    'Start work only when you hold the claim. If the quest is available, use `tanduna.quests.claim` or Claim on its page. The Tanduna Gauntlet bounces a pull request that:',
    '',
    `- does not name this quest: push branch \`${questBranch(task.id)}\` (a suffix such as \`${questBranch(task.id)}-short-name\` is fine) or add the line \`Quest: ${task.id}\` to the description;`,
    '- is not opened by the GitHub account linked on Tanduna to the person holding the claim (link it at `/me/settings`);',
    '- changes any path outside the allowed work paths, or any excluded path;',
    "- fails the repository's own CI.",
    '',
    'The Gauntlet never merges and never runs code. A maintainer reviews what passes.',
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
