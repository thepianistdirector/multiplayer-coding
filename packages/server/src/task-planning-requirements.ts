import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import { planningError } from './planning-errors.js';
import type {
  ProjectRepositoryConnection,
  TaskModelRequirement,
  TaskEffortLevel,
} from './models.js';

/** Planning preferences only. This does not extend runner admission or signed task fields. */
export interface PlanningModelChoice {
  provider: string;
  model: string;
  effort: TaskEffortLevel;
}
export interface TaskPlanningSkill {
  name: string;
  repositoryUrl: string;
  commitSha: string;
  path: string;
  downloadUrl: string;
}
export interface TaskPlanningRequirements {
  schemaVersion: 1;
  repository: { connectionId: string; baseBranch: string | null; baseSha: string | null } | null;
  models: {
    recommended: PlanningModelChoice | null;
    fallback: PlanningModelChoice | null;
    allowed: PlanningModelChoice[];
  } | null;
  deliverable: { kind: string; description: string } | null;
  verification: {
    automated: { commands: string[]; notApplicableReason: string | null };
    manual: { steps: string[]; evidence: string[]; notApplicableReason: string | null };
  } | null;
  acceptanceWorkflow: string[];
  requiredSkills: TaskPlanningSkill[];
}
/** Only the host may supply observed facts; none of these fields are accepted by the input parser. */
export interface TaskPlanningSourceEvidence {
  repository: {
    projectId: string;
    connectionId: string;
    repositoryUrl: string;
    visibility: 'PUBLIC';
    baseBranch: string;
    baseSha: string;
    observedAt: number;
  } | null;
  skills: {
    repositoryUrl: string;
    commitSha: string;
    path: string;
    downloadUrl: string;
    observedAt: number;
  }[];
}
export interface TaskPlanningCompletenessContext {
  projectId: string;
  fields: TaskRevisionFields;
  modelRequirement: TaskModelRequirement | null;
  sourceEvidence?: TaskPlanningSourceEvidence;
}
export interface TaskPlanningCompletenessIssue {
  path: string;
  code: string;
  message: string;
}
export interface TaskPlanningCompleteness {
  status: 'INCOMPLETE' | 'COMPLETE';
  issues: TaskPlanningCompletenessIssue[];
}
export const TASK_PLANNING_REQUIREMENTS_LIMITS = {
  connectionIdCodepoints: 160,
  branchCodepoints: 255,
  providerCodepoints: 40,
  modelCodepoints: 80,
  modelAlternatives: 8,
  deliverableKindCodepoints: 160,
  deliverableDescriptionCodepoints: 4000,
  commands: 64,
  commandCodepoints: 2000,
  manualSteps: 32,
  manualStepCodepoints: 2000,
  manualEvidenceItems: 16,
  manualEvidenceCodepoints: 1000,
  notApplicableReasonCodepoints: 2000,
  skills: 8,
  skillNameCodepoints: 120,
  skillPathCodepoints: 1024,
  urlCodepoints: 2048,
  aggregateUtf8Bytes: 100_000,
} as const;
const efforts: readonly TaskEffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const limits = TASK_PLANNING_REQUIREMENTS_LIMITS;
const fullSha = (value: string) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value);
const sameSha = (left: string | null | undefined, right: string | null | undefined) =>
  typeof left === 'string' &&
  typeof right === 'string' &&
  left.toLowerCase() === right.toLowerCase();
const choiceKey = (choice: PlanningModelChoice) =>
  JSON.stringify([choice.provider, choice.model, choice.effort]);
function invalid(path: string, message: string): never {
  throw planningError('INVALID_INPUT', `${path}: ${message}`, path === 'planningRequirements' ? 'requirements' : `requirements.${path}`);
}
function object(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid(path, 'must be an object');
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== keys.length ||
    keys.some((key) => !Object.prototype.hasOwnProperty.call(row, key)) ||
    Object.keys(row).some((key) => !keys.includes(key))
  )
    invalid(path, 'has invalid fields');
  return row;
}

/** Exact shape, bounded Unicode text, preserved order/whitespace, no defaults or source requests. */
export function parseTaskPlanningRequirements(value: unknown): TaskPlanningRequirements | null {
  if (value === null) return null;
  let bytes = 0;
  const text = (input: unknown, path: string, max: number): string => {
    if (typeof input !== 'string') invalid(path, 'must be text');
    const points = Array.from(input);
    if (points.length > max) invalid(path, `must contain at most ${max} characters`);
    if (
      points.some((point) => {
        const code = point.codePointAt(0)!;
        return code === 0 || (code >= 0xd800 && code <= 0xdfff);
      })
    )
      invalid(path, 'contains unsupported text');
    bytes += new TextEncoder().encode(input).length;
    if (bytes > limits.aggregateUtf8Bytes)
      invalid('planningRequirements', 'must contain at most 100000 UTF-8 bytes');
    return input;
  };
  const nullableText = (input: unknown, path: string, max: number) =>
    input === null ? null : text(input, path, max);
  const list = (input: unknown, path: string, maxItems: number, maxText: number): string[] => {
    if (!Array.isArray(input) || input.length > maxItems)
      invalid(path, `must be an array of at most ${maxItems} items`);
    return Array.from(input, (item, index) => text(item, `${path}[${index}]`, maxText));
  };
  const url = (input: unknown, path: string): string => {
    const result = text(input, path, limits.urlCodepoints);
    // Empty fields can be saved in an incomplete draft. Nonempty URLs must be usable public-link syntax.
    if (result !== '') {
      let parsed: URL;
      try {
        parsed = new URL(result);
      } catch {
        invalid(path, 'must be an absolute HTTPS URL');
      }
      if (
        !result.startsWith('https://') ||
        parsed.protocol !== 'https:' ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password ||
        parsed.hash ||
        parsed.search ||
        result.trim() !== result
      )
        invalid(path, 'must be an absolute HTTPS URL without credentials, query or fragment');
    }
    return result;
  };
  const sha = (input: unknown, path: string): string => {
    const result = text(input, path, 64);
    if (result !== '' && !fullSha(result)) invalid(path, 'must be a full 40- or 64-hex commit ID');
    return result;
  };
  const choice = (input: unknown, path: string): PlanningModelChoice => {
    const row = object(input, ['provider', 'model', 'effort'], path);
    const provider = text(row.provider, `${path}.provider`, limits.providerCodepoints);
    const model = text(row.model, `${path}.model`, limits.modelCodepoints);
    const effort = text(row.effort, `${path}.effort`, 6);
    if (!provider.trim() || !model.trim() || !efforts.includes(effort as TaskEffortLevel))
      invalid(path, 'requires provider, model and a supported explicit effort');
    return { provider, model, effort: effort as TaskEffortLevel };
  };
  const row = object(
    value,
    [
      'schemaVersion',
      'repository',
      'models',
      'deliverable',
      'verification',
      'acceptanceWorkflow',
      'requiredSkills',
    ],
    'planningRequirements',
  );
  if (row.schemaVersion !== 1) invalid('schemaVersion', 'must be 1');
  let repository: TaskPlanningRequirements['repository'] = null;
  if (row.repository !== null) {
    const repo = object(row.repository, ['connectionId', 'baseBranch', 'baseSha'], 'repository');
    repository = {
      connectionId: text(
        repo.connectionId,
        'repository.connectionId',
        limits.connectionIdCodepoints,
      ),
      baseBranch: nullableText(repo.baseBranch, 'repository.baseBranch', limits.branchCodepoints),
      baseSha: repo.baseSha === null ? null : sha(repo.baseSha, 'repository.baseSha'),
    };
  }
  let models: TaskPlanningRequirements['models'] = null;
  if (row.models !== null) {
    const model = object(row.models, ['recommended', 'fallback', 'allowed'], 'models');
    if (!Array.isArray(model.allowed) || model.allowed.length > limits.modelAlternatives)
      invalid('models.allowed', 'must contain at most 8 choices');
    const allowed = Array.from(model.allowed, (item, index) =>
      choice(item, `models.allowed[${index}]`),
    );
    const keys = new Set(allowed.map(choiceKey));
    if (keys.size !== allowed.length) invalid('models.allowed', 'choices must be distinct');
    const recommended =
      model.recommended === null ? null : choice(model.recommended, 'models.recommended');
    const fallback = model.fallback === null ? null : choice(model.fallback, 'models.fallback');
    for (const [name, selected] of [
      ['recommended', recommended],
      ['fallback', fallback],
    ] as const)
      if (selected && !keys.has(choiceKey(selected)))
        invalid(`models.${name}`, 'must be an exact allowed choice');
    models = { recommended, fallback, allowed };
  }
  let deliverable: TaskPlanningRequirements['deliverable'] = null;
  if (row.deliverable !== null) {
    const item = object(row.deliverable, ['kind', 'description'], 'deliverable');
    deliverable = {
      kind: text(item.kind, 'deliverable.kind', limits.deliverableKindCodepoints),
      description: text(
        item.description,
        'deliverable.description',
        limits.deliverableDescriptionCodepoints,
      ),
    };
  }
  let verification: TaskPlanningRequirements['verification'] = null;
  if (row.verification !== null) {
    const item = object(row.verification, ['automated', 'manual'], 'verification');
    const automated = object(
      item.automated,
      ['commands', 'notApplicableReason'],
      'verification.automated',
    );
    const manual = object(
      item.manual,
      ['steps', 'evidence', 'notApplicableReason'],
      'verification.manual',
    );
    verification = {
      automated: {
        commands: list(
          automated.commands,
          'verification.automated.commands',
          limits.commands,
          limits.commandCodepoints,
        ),
        notApplicableReason: nullableText(
          automated.notApplicableReason,
          'verification.automated.notApplicableReason',
          limits.notApplicableReasonCodepoints,
        ),
      },
      manual: {
        steps: list(
          manual.steps,
          'verification.manual.steps',
          limits.manualSteps,
          limits.manualStepCodepoints,
        ),
        evidence: list(
          manual.evidence,
          'verification.manual.evidence',
          limits.manualEvidenceItems,
          limits.manualEvidenceCodepoints,
        ),
        notApplicableReason: nullableText(
          manual.notApplicableReason,
          'verification.manual.notApplicableReason',
          limits.notApplicableReasonCodepoints,
        ),
      },
    };
  }
  if (!Array.isArray(row.requiredSkills) || row.requiredSkills.length > limits.skills)
    invalid('requiredSkills', 'must contain at most 8 skills');
  const requiredSkills = Array.from(row.requiredSkills, (input, index): TaskPlanningSkill => {
    const at = `requiredSkills[${index}]`;
    const item = object(input, ['name', 'repositoryUrl', 'commitSha', 'path', 'downloadUrl'], at);
    const path = text(item.path, `${at}.path`, limits.skillPathCodepoints);
    if (
      path &&
      (path.startsWith('/') ||
        path.includes('\\') ||
        path.split('/').some((part) => part === '.' || part === '..' || part === ''))
    )
      invalid(`${at}.path`, 'must be a repository-relative file path');
    return {
      name: text(item.name, `${at}.name`, limits.skillNameCodepoints),
      repositoryUrl: url(item.repositoryUrl, `${at}.repositoryUrl`),
      commitSha: sha(item.commitSha, `${at}.commitSha`),
      path,
      downloadUrl: url(item.downloadUrl, `${at}.downloadUrl`),
    };
  });
  const pins = requiredSkills
    .filter((item) => item.repositoryUrl && item.commitSha && item.path)
    .map((item) => JSON.stringify([item.repositoryUrl, item.commitSha.toLowerCase(), item.path]));
  if (new Set(pins).size !== pins.length)
    invalid('requiredSkills', 'the same pinned skill must not be repeated');
  const acceptanceWorkflow = list(
    row.acceptanceWorkflow,
    'acceptanceWorkflow',
    limits.manualSteps,
    limits.manualStepCodepoints,
  );
  return {
    schemaVersion: 1,
    repository,
    models,
    deliverable,
    verification,
    acceptanceWorkflow,
    requiredSkills,
  };
}

/** Deterministic planning completeness, not quality approval or execution readiness. No IO. */
export function taskPlanningCompleteness(
  input: TaskPlanningRequirements | null,
  context: TaskPlanningCompletenessContext,
): TaskPlanningCompleteness {
  input = parseTaskPlanningRequirements(input);
  const issues: TaskPlanningCompletenessIssue[] = [];
  const issue = (path: string, code: string, message: string) =>
    issues.push({ path, code, message });
  const nonblank = (value: string | null | undefined) => Boolean(value?.trim());
  const validTime = (value: number | undefined) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  for (const field of ['title', 'goal', 'body'] as const)
    if (!nonblank(context.fields[field]))
      issue(`fields.${field}`, 'MISSING', `Add the task ${field}.`);
  if (
    !context.fields.acceptanceCriteria.length ||
    context.fields.acceptanceCriteria.some((item) => !nonblank(item))
  )
    issue('fields.acceptanceCriteria', 'MISSING', 'Add ordered, nonempty acceptance criteria.');
  if (!input) {
    issue('planningRequirements', 'MISSING', 'Add the task planning requirements.');
    return { status: 'INCOMPLETE', issues };
  }
  const repo = input.repository;
  if (!repo || !nonblank(repo.connectionId) || !nonblank(repo.baseBranch) || !repo.baseSha)
    issue(
      'repository',
      'MISSING',
      'Choose the connected repository, base branch and complete commit ID.',
    );
  if (
    repo &&
    (context.fields.repositoryId !== repo.connectionId || context.fields.baseSha !== repo.baseSha)
  )
    issue(
      'repository',
      'MISMATCH',
      'The planning repository and base commit must agree with the saved task fields.',
    );
  const observed = context.sourceEvidence?.repository;
  if (
    !repo ||
    !observed ||
    observed.visibility !== 'PUBLIC' ||
    observed.projectId !== context.projectId ||
    observed.connectionId !== repo.connectionId ||
    observed.baseBranch !== repo.baseBranch ||
    !sameSha(observed.baseSha, repo.baseSha) ||
    !observed.repositoryUrl.startsWith('https://') ||
    !validTime(observed.observedAt)
  )
    issue(
      'repository',
      'NOT_OBSERVED',
      'The selected public repository and branch/commit baseline have not been confirmed by a matching source read.',
    );
  const models = input.models;
  if (!models?.allowed.length)
    issue('models.allowed', 'MISSING', 'Specify the permitted model and effort choices.');
  if (!models?.recommended)
    issue('models.recommended', 'MISSING', 'Recommend one permitted model and effort.');
  // The exact schema requires this key: null means no fallback is permitted.
  if (
    models?.recommended &&
    models.fallback &&
    models.recommended.provider === models.fallback.provider &&
    models.recommended.model === models.fallback.model
  )
    issue(
      'models.fallback',
      'SAME_MODEL',
      'Choose a different fallback model; changing effort alone is not a model fallback.',
    );
  if (!context.modelRequirement?.allowed.length)
    issue('modelRequirement', 'MISSING', 'Save the corresponding existing model requirement.');
  if (models && context.modelRequirement) {
    for (const [index, choice] of models.allowed.entries()) {
      const compatible = context.modelRequirement.allowed.some(
        (item) =>
          item.provider === choice.provider &&
          item.model === choice.model &&
          (item.minEffort === null ||
            efforts.indexOf(choice.effort) >= efforts.indexOf(item.minEffort)),
      );
      if (!compatible)
        issue(
          `models.allowed[${index}]`,
          'MISMATCH',
          'This choice is absent from the saved model requirement or below its minimum effort.',
        );
    }
    if (
      context.modelRequirement.allowed.some(
        (item) =>
          !models.allowed.some(
            (choice) => choice.provider === item.provider && choice.model === item.model,
          ),
      )
    )
      issue(
        'modelRequirement.allowed',
        'MISMATCH',
        'Every saved allowed model needs an explicit planning effort choice.',
      );
  }
  if (
    !input.deliverable ||
    !nonblank(input.deliverable.kind) ||
    !nonblank(input.deliverable.description)
  )
    issue('deliverable', 'MISSING', 'Describe the expected deliverable and its type.');
  if (input.deliverable && context.fields.expectedArtifactType !== input.deliverable.kind)
    issue(
      'deliverable.kind',
      'MISMATCH',
      'The deliverable type must agree with the saved expected artifact.',
    );
  const verification = input.verification;
  if (!verification)
    issue('verification', 'MISSING', 'Describe the automated or manual validation workflow.');
  else {
    const { automated, manual } = verification;
    if (JSON.stringify(automated.commands) !== JSON.stringify(context.fields.requiredCommands))
      issue(
        'verification.automated.commands',
        'MISMATCH',
        'Commands must preserve the saved required command list and order.',
      );
    if (
      automated.commands.some((item) => !nonblank(item)) ||
      (!automated.commands.length && !nonblank(automated.notApplicableReason))
    )
      issue(
        'verification.automated',
        'MISSING',
        'Supply relevant commands or explain why automated checks do not apply.',
      );
    if (
      manual.steps.some((item) => !nonblank(item)) ||
      (!manual.steps.length && !nonblank(manual.notApplicableReason))
    )
      issue(
        'verification.manual',
        'MISSING',
        'Supply manual QA steps or explain why they do not apply.',
      );
    if (
      manual.steps.length &&
      (!manual.evidence.length || manual.evidence.some((item) => !nonblank(item)))
    )
      issue(
        'verification.manual.evidence',
        'MISSING',
        'Describe the evidence to collect for the manual checks.',
      );
    if (
      (automated.commands.length && nonblank(automated.notApplicableReason)) ||
      (manual.steps.length && nonblank(manual.notApplicableReason))
    )
      issue(
        'verification',
        'CONTRADICTORY',
        'Choose checks or a not-applicable explanation for each workflow, rather than both.',
      );
    if (!automated.commands.length && !manual.steps.length)
      issue(
        'verification',
        'NO_CHECKS',
        'Include at least one real automated check or manual QA step.',
      );
  }
  if (!input.acceptanceWorkflow.length || input.acceptanceWorkflow.some((item) => !nonblank(item)))
    issue(
      'acceptanceWorkflow',
      'MISSING',
      'Describe the ordered contributor evidence and maintainer acceptance steps.',
    );
  if (
    !context.fields.allowedPaths.length ||
    context.fields.allowedPaths.some((item) => !nonblank(item))
  )
    issue('fields.allowedPaths', 'MISSING', 'Specify the repository paths in scope for this work.');
  // An explicit empty list means no mandatory skills; listed skills still need evidence.
  for (const [index, skill] of input.requiredSkills.entries()) {
    const at = `requiredSkills[${index}]`;
    if (
      ![skill.name, skill.repositoryUrl, skill.commitSha, skill.path, skill.downloadUrl].every(
        nonblank,
      )
    )
      issue(at, 'MISSING', 'Complete the skill name, repository, commit, path and download URL.');
    const match = context.sourceEvidence?.skills.some(
      (item) =>
        item.repositoryUrl === skill.repositoryUrl &&
        sameSha(item.commitSha, skill.commitSha) &&
        item.path === skill.path &&
        item.downloadUrl === skill.downloadUrl &&
        validTime(item.observedAt),
    );
    if (!match)
      issue(
        at,
        'NOT_OBSERVED',
        'Public download of this exact pinned skill has not been confirmed by a matching source read.',
      );
  }
  return { status: issues.length ? 'INCOMPLETE' : 'COMPLETE', issues };
}

/** Trusted host adapter only. Implementations verify connected source and anonymous pinned downloads. */
export interface TaskPlanningEvidenceAdapter {
  observe(
    projectId: string,
    requirements: TaskPlanningRequirements,
    savedConnection: ProjectRepositoryConnection | null,
  ): Promise<TaskPlanningSourceEvidence>;
}
export function parseTaskPlanningSourceEvidence(value: unknown): TaskPlanningSourceEvidence | null {
  if (value === null) return null;
  const row = object(value, ['repository', 'skills'], 'sourceEvidence');
  const https = (v: unknown) => {
    if (typeof v !== 'string') return false;
    try {
      const u = new URL(v);
      return (
        v.startsWith('https://') &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash &&
        v.length <= 2048
      );
    } catch {
      return false;
    }
  };
  const time = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if (row.repository !== null) {
    const r = object(
      row.repository,
      [
        'projectId',
        'connectionId',
        'repositoryUrl',
        'visibility',
        'baseBranch',
        'baseSha',
        'observedAt',
      ],
      'sourceEvidence.repository',
    );
    if (
      ![r.projectId, r.connectionId, r.baseBranch].every(
        (v) => typeof v === 'string' && v.trim() && v.length <= 255,
      ) ||
      typeof r.baseSha !== 'string' ||
      !fullSha(r.baseSha) ||
      !https(r.repositoryUrl) ||
      r.visibility !== 'PUBLIC' ||
      !time(r.observedAt)
    )
      invalid('sourceEvidence.repository', 'invalid observed source');
  }
  if (!Array.isArray(row.skills) || row.skills.length > limits.skills)
    invalid('sourceEvidence.skills', 'invalid observed skills');
  for (const item of row.skills) {
    const skill = object(
      item,
      ['repositoryUrl', 'commitSha', 'path', 'downloadUrl', 'observedAt'],
      'sourceEvidence.skills',
    );
    if (
      !https(skill.repositoryUrl) ||
      !https(skill.downloadUrl) ||
      typeof skill.commitSha !== 'string' ||
      !fullSha(skill.commitSha) ||
      typeof skill.path !== 'string' ||
      !skill.path ||
      skill.path.length > 1024 ||
      !time(skill.observedAt)
    )
      invalid('sourceEvidence.skills', 'invalid observed skill');
  }
  return structuredClone(value) as TaskPlanningSourceEvidence;
}
