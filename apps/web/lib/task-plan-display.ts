import type { TaskPlanningRequirements, TaskPlanningSourceEvidence, TaskPublication } from '@multiplayer/server';

/*
 * Pure projection of a stored TaskPublication into the display-only data the
 * frozen plan view renders. This runs on the server before the client boundary,
 * so the browser's Flight payload carries exactly the fields the view reads and
 * nothing else: no publication identity, creator, timestamps, review attempts,
 * request ids, provider evidence, approval text or task revision ids.
 *
 * Every field is selected by name. No backend object is spread, so a field
 * added to TaskPublication later is excluded until somebody adds it here.
 * Type-only imports keep this module free of any server runtime code, which
 * lets the client view import the display types without pulling in the server.
 */

type BackendSnapshot = TaskPublication['request']['snapshot'];
type BackendTask = BackendSnapshot['tasks'][number];
type BackendWavedTask = Extract<BackendSnapshot, { schemaVersion: 2 | 3 }>['tasks'][number];
type BackendPlannedTask = Extract<BackendSnapshot, { schemaVersion: 3 }>['tasks'][number];
type BackendWave = Extract<BackendSnapshot, { schemaVersion: 2 | 3 }>['waves'][number];
type BackendFields = BackendTask['fields'];
type BackendModelRequirement = NonNullable<BackendTask['modelRequirement']>;
type BackendModelOption = BackendModelRequirement['allowed'][number];
type BackendReview = TaskPublication['review'];
type BackendFinding = Extract<BackendReview, { status: 'PASSED' | 'CHANGES_REQUESTED' }>['findings'][number];
type PlanningChoice = NonNullable<TaskPlanningRequirements['models']>['allowed'][number];

/** The saved task fields the frozen plan view prints. Exactly the keys a valid snapshot carries. */
export interface TaskPlanDisplayFields {
  title: string;
  goal: string;
  body: string;
  acceptanceCriteria: string[];
  repositoryId: string | null;
  baseSha: string | null;
  allowedPaths: string[];
  prohibitedPaths: string[];
  requiredCommands: string[];
  networkPolicy: BackendFields['networkPolicy'];
  secretScope: string[];
  maxExecutionPermissions: string[];
  expectedArtifactType: string | null;
}

export interface TaskPlanDisplayModelOption {
  provider: string;
  model: string;
  minEffort: BackendModelOption['minEffort'];
}

export interface TaskPlanDisplayModelRequirement {
  allowed: TaskPlanDisplayModelOption[];
  note: string | null;
}

/** One frozen task as displayed: identity for keys/links, order data, and the rendered fields. */
export interface TaskPlanDisplayTask {
  taskId: string;
  revision: number;
  fields: TaskPlanDisplayFields;
  modelRequirement: TaskPlanDisplayModelRequirement | null;
  dependsOnTaskIds: string[];
}

export interface TaskPlanDisplayWavedTask extends TaskPlanDisplayTask {
  waveId: string | null;
}

/** Version 3 adds each task's frozen planning requirements and the recorded source observations. */
export interface TaskPlanDisplayPlannedTask extends TaskPlanDisplayWavedTask {
  planningRequirements: TaskPlanningRequirements | null;
  planningSourceEvidence: TaskPlanningSourceEvidence | null;
}

export interface TaskPlanDisplayWave {
  id: string;
  name: string;
}

export interface TaskPlanDisplaySnapshotV1 {
  schemaVersion: 1;
  /** Array order is the roadmap order. */
  tasks: TaskPlanDisplayTask[];
}

export interface TaskPlanDisplaySnapshotV2 {
  schemaVersion: 2;
  waves: TaskPlanDisplayWave[];
  tasks: TaskPlanDisplayWavedTask[];
}

export interface TaskPlanDisplaySnapshotV3 {
  schemaVersion: 3;
  waves: TaskPlanDisplayWave[];
  tasks: TaskPlanDisplayPlannedTask[];
}

/** Only these three versions exist; the projection refuses anything else at the type level. */
export type TaskPlanDisplaySnapshot = TaskPlanDisplaySnapshotV1 | TaskPlanDisplaySnapshotV2 | TaskPlanDisplaySnapshotV3;

export interface TaskPlanDisplayFinding {
  taskId: string | null;
  severity: BackendFinding['severity'];
  detail: string;
}

/** The review as displayed: outcome plus the text shown for a completed review, nothing about how it ran. */
export type TaskPlanDisplayReview =
  | { status: 'PENDING' | 'RUNNING' | 'FAILED' }
  | {
      status: 'PASSED' | 'CHANGES_REQUESTED';
      summary: string;
      findings: TaskPlanDisplayFinding[];
      limitations: string[];
      /** The model a self-reviewing maintainer's agent reported; null for Tanduna's own reviewer. */
      selfReviewModel: string | null;
    };

export interface TaskPlanDisplay {
  optionKey: string;
  /** Decides whether published task briefs are linked. */
  status: TaskPublication['status'];
  request: {
    /** The frozen record identifier shown to the reader. */
    snapshotHash: string;
    snapshot: TaskPlanDisplaySnapshot;
  };
  review: TaskPlanDisplayReview;
}

function unreachable(_value: never, what: string): never {
  throw new TypeError(`Unsupported ${what} in task publication display projection`);
}

function displayFields(fields: BackendFields): TaskPlanDisplayFields {
  return {
    title: fields.title,
    goal: fields.goal,
    body: fields.body,
    acceptanceCriteria: [...fields.acceptanceCriteria],
    repositoryId: fields.repositoryId,
    baseSha: fields.baseSha,
    allowedPaths: [...fields.allowedPaths],
    prohibitedPaths: [...fields.prohibitedPaths],
    requiredCommands: [...fields.requiredCommands],
    networkPolicy: fields.networkPolicy,
    secretScope: [...fields.secretScope],
    maxExecutionPermissions: [...fields.maxExecutionPermissions],
    expectedArtifactType: fields.expectedArtifactType,
  };
}

function displayModelOption(option: BackendModelOption): TaskPlanDisplayModelOption {
  return { provider: option.provider, model: option.model, minEffort: option.minEffort };
}

function displayModelRequirement(requirement: BackendTask['modelRequirement']): TaskPlanDisplayModelRequirement | null {
  return requirement === null ? null : { allowed: requirement.allowed.map(displayModelOption), note: requirement.note };
}

function displayTask(task: BackendTask): TaskPlanDisplayTask {
  return {
    taskId: task.taskId,
    revision: task.revision,
    fields: displayFields(task.fields),
    modelRequirement: displayModelRequirement(task.modelRequirement),
    dependsOnTaskIds: [...task.dependsOnTaskIds],
  };
}

function displayWavedTask(task: BackendWavedTask): TaskPlanDisplayWavedTask {
  const base = displayTask(task);
  return {
    taskId: base.taskId,
    revision: base.revision,
    fields: base.fields,
    modelRequirement: base.modelRequirement,
    dependsOnTaskIds: base.dependsOnTaskIds,
    waveId: task.waveId,
  };
}

function displayChoice(value: Readonly<PlanningChoice>): PlanningChoice {
  return { provider: value.provider, model: value.model, effort: value.effort };
}

/** Field-by-field copy of the frozen planning requirements; the same values the view already printed. */
function displayPlanningRequirements(r: BackendPlannedTask['planningRequirements']): TaskPlanningRequirements | null {
  if (r === null) return null;
  return {
    schemaVersion: 1,
    repository:
      r.repository === null
        ? null
        : { connectionId: r.repository.connectionId, baseBranch: r.repository.baseBranch, baseSha: r.repository.baseSha },
    models:
      r.models === null
        ? null
        : {
            recommended: r.models.recommended === null ? null : displayChoice(r.models.recommended),
            fallback: r.models.fallback === null ? null : displayChoice(r.models.fallback),
            allowed: r.models.allowed.map(displayChoice),
          },
    deliverable: r.deliverable === null ? null : { kind: r.deliverable.kind, description: r.deliverable.description },
    verification:
      r.verification === null
        ? null
        : {
            automated: {
              commands: [...r.verification.automated.commands],
              notApplicableReason: r.verification.automated.notApplicableReason,
            },
            manual: {
              steps: [...r.verification.manual.steps],
              evidence: [...r.verification.manual.evidence],
              notApplicableReason: r.verification.manual.notApplicableReason,
            },
          },
    acceptanceWorkflow: [...r.acceptanceWorkflow],
    requiredSkills: r.requiredSkills.map((skill) => ({
      name: skill.name,
      repositoryUrl: skill.repositoryUrl,
      commitSha: skill.commitSha,
      path: skill.path,
      downloadUrl: skill.downloadUrl,
    })),
  };
}

/** Field-by-field copy of the recorded source observations; the same values the view already printed. */
function displayPlanningSourceEvidence(e: BackendPlannedTask['planningSourceEvidence']): TaskPlanningSourceEvidence | null {
  if (e === null) return null;
  return {
    repository:
      e.repository === null
        ? null
        : {
            projectId: e.repository.projectId,
            connectionId: e.repository.connectionId,
            repositoryUrl: e.repository.repositoryUrl,
            visibility: e.repository.visibility,
            baseBranch: e.repository.baseBranch,
            baseSha: e.repository.baseSha,
            observedAt: e.repository.observedAt,
          },
    skills: e.skills.map((skill) => ({
      repositoryUrl: skill.repositoryUrl,
      commitSha: skill.commitSha,
      path: skill.path,
      downloadUrl: skill.downloadUrl,
      observedAt: skill.observedAt,
    })),
  };
}

function displayPlannedTask(task: BackendPlannedTask): TaskPlanDisplayPlannedTask {
  const base = displayWavedTask(task);
  return {
    taskId: base.taskId,
    revision: base.revision,
    fields: base.fields,
    modelRequirement: base.modelRequirement,
    dependsOnTaskIds: base.dependsOnTaskIds,
    waveId: base.waveId,
    planningRequirements: displayPlanningRequirements(task.planningRequirements),
    planningSourceEvidence: displayPlanningSourceEvidence(task.planningSourceEvidence),
  };
}

function displayWave(wave: BackendWave): TaskPlanDisplayWave {
  return { id: wave.id, name: wave.name };
}

/*
 * Per-item projections for the bounded page view (`published-task-plan-page.ts`).
 * They are the same field picks the full snapshot projection below uses, exported
 * so one page of frozen items is projected without forging a whole snapshot.
 */
export { displayTask as taskPlanDisplayTask, displayWavedTask as taskPlanDisplayWavedTask, displayPlannedTask as taskPlanDisplayPlannedTask };

/** Rendered task and wave data only; approval text, project id and revision ids stay on the server. */
export function taskPlanDisplaySnapshot(snapshot: BackendSnapshot): TaskPlanDisplaySnapshot {
  switch (snapshot.schemaVersion) {
    case 1:
      return { schemaVersion: 1, tasks: snapshot.tasks.map((task) => displayTask(task)) };
    case 2:
      return {
        schemaVersion: 2,
        waves: snapshot.waves.map(displayWave),
        tasks: snapshot.tasks.map((task) => displayWavedTask(task)),
      };
    case 3:
      return {
        schemaVersion: 3,
        waves: snapshot.waves.map(displayWave),
        tasks: snapshot.tasks.map((task) => displayPlannedTask(task)),
      };
    default:
      return unreachable(snapshot, 'snapshot version');
  }
}

function displayFinding(finding: BackendFinding): TaskPlanDisplayFinding {
  return { taskId: finding.taskId, severity: finding.severity, detail: finding.detail };
}

/** Outcome and displayed text only; binding ids, timing, failure reasons and provider evidence are dropped. */
export function taskPlanDisplayReview(review: BackendReview): TaskPlanDisplayReview {
  switch (review.status) {
    case 'PENDING':
    case 'RUNNING':
    case 'FAILED':
      return { status: review.status };
    case 'PASSED':
    case 'CHANGES_REQUESTED':
      return {
        status: review.status,
        summary: review.summary,
        findings: review.findings.map(displayFinding),
        limitations: [...review.limitations],
        selfReviewModel: review.evidence.kind === 'maintainer_agent' ? review.evidence.model : null,
      };
    default:
      return unreachable(review, 'review status');
  }
}

/** The whole display DTO for one publication. Plain data, safe to hand to a client component. */
export function taskPlanDisplay(publication: TaskPublication): TaskPlanDisplay {
  return {
    optionKey: publication.optionKey,
    status: publication.status,
    request: {
      snapshotHash: publication.request.snapshotHash,
      snapshot: taskPlanDisplaySnapshot(publication.request.snapshot),
    },
    review: taskPlanDisplayReview(publication.review),
  };
}
