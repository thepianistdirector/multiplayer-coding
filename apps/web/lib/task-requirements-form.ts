import type {
  PlanningModelChoice,
  TaskEffortLevel,
  TaskModelRequirement,
  TaskPlanningRequirements,
  TaskPlanningSkill,
} from '@multiplayer/server';
import type { TaskRevisionFields } from '@multiplayer/domain';

// The client form imports this module, so it holds copies of two server constants
// instead of bundling the server; tests/task-requirements-form.test.ts keeps them equal.
export const REQUIREMENT_EFFORTS: readonly TaskEffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];
export const REQUIREMENT_SKILLS_MAX = 8;

/**
 * The web form for a draft quest's planning requirements. It writes the same object
 * `tanduna.tasks.set_requirements` writes. Fields the quest already saves (repository,
 * base commit, deliverable kind, validation commands, permitted models) come from the
 * saved quest, never from the form, so the plan always agrees with them.
 */
export type RequirementsSkillValues = Record<keyof TaskPlanningSkill, string>;
export type RequirementsFormValues = {
  expectedRevision: string;
  /** JSON of the permitted models shown, so a change made elsewhere is caught before saving. */
  modelsShown: string;
  baseBranch: string;
  /** One effort per permitted model, in the saved order. */
  efforts: string[];
  /** Index into the permitted models, or '' for none. */
  recommended: string;
  fallback: string;
  deliverableDescription: string;
  automatedNotApplicable: string;
  manualSteps: string[];
  manualEvidence: string[];
  manualNotApplicable: string;
  acceptanceWorkflow: string[];
  skills: RequirementsSkillValues[];
};
export type RequirementsField =
  | 'baseBranch'
  | 'models'
  | 'deliverableDescription'
  | 'automated'
  | 'manual'
  | 'acceptanceWorkflow'
  | 'skills';
export type RequirementsFormState =
  | { status: 'idle' }
  | { status: 'rejected' | 'uncertain'; values: RequirementsFormValues; message: string; field?: RequirementsField };
export type RequirementsFormAction = (
  state: RequirementsFormState,
  data: FormData,
) => Promise<RequirementsFormState>;

export const SKILL_KEYS = ['name', 'repositoryUrl', 'commitSha', 'path', 'downloadUrl'] as const;
const blankSkill = (): RequirementsSkillValues => ({ name: '', repositoryUrl: '', commitSha: '', path: '', downloadUrl: '' });

/** The efforts a permitted model may be planned at: its minimum and above. */
export function effortsFrom(minEffort: TaskEffortLevel | null): TaskEffortLevel[] {
  return REQUIREMENT_EFFORTS.slice(minEffort ? REQUIREMENT_EFFORTS.indexOf(minEffort) : 0);
}

function shownModels(requirement: TaskModelRequirement | null) {
  return (requirement?.allowed ?? []).map(({ provider, model, minEffort }) => ({ provider, model, minEffort }));
}

const sameChoice = (left: { provider: string; model: string }, right: { provider: string; model: string }) =>
  left.provider === right.provider && left.model === right.model;

export function initialRequirementsValues(
  revision: number,
  saved: TaskPlanningRequirements | null,
  modelRequirement: TaskModelRequirement | null,
): RequirementsFormValues {
  const models = shownModels(modelRequirement);
  const choiceIndex = (choice: PlanningModelChoice | null | undefined) => {
    const index = choice ? models.findIndex((item) => sameChoice(item, choice)) : -1;
    return index < 0 ? '' : String(index);
  };
  return {
    expectedRevision: String(revision),
    modelsShown: JSON.stringify(models),
    baseBranch: saved?.repository?.baseBranch ?? '',
    efforts: models.map((item) => {
      const planned = saved?.models?.allowed.find((choice) => sameChoice(item, choice))?.effort;
      const allowed = effortsFrom(item.minEffort);
      return planned && allowed.includes(planned) ? planned : (item.minEffort ?? 'high');
    }),
    recommended: choiceIndex(saved?.models?.recommended),
    fallback: choiceIndex(saved?.models?.fallback),
    deliverableDescription: saved?.deliverable?.description ?? '',
    automatedNotApplicable: saved?.verification?.automated.notApplicableReason ?? '',
    manualSteps: saved?.verification?.manual.steps.length ? [...saved.verification.manual.steps] : [''],
    manualEvidence: saved?.verification?.manual.evidence.length ? [...saved.verification.manual.evidence] : [''],
    manualNotApplicable: saved?.verification?.manual.notApplicableReason ?? '',
    acceptanceWorkflow: saved?.acceptanceWorkflow.length ? [...saved.acceptanceWorkflow] : [''],
    skills: saved?.requiredSkills.length ? saved.requiredSkills.map((skill) => ({ ...skill })) : [],
  };
}

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};
const texts = (data: FormData, name: string) =>
  data.getAll(name).map((value) => (typeof value === 'string' ? value : ''));

export function readRequirementsValues(data: FormData): RequirementsFormValues {
  const skillColumns = Object.fromEntries(SKILL_KEYS.map((key) => [key, texts(data, `skill.${key}`)])) as Record<
    keyof TaskPlanningSkill,
    string[]
  >;
  const skillCount = Math.max(0, ...SKILL_KEYS.map((key) => skillColumns[key].length));
  return {
    expectedRevision: text(data, 'expectedRevision'),
    modelsShown: text(data, 'modelsShown'),
    baseBranch: text(data, 'baseBranch'),
    efforts: texts(data, 'effort'),
    recommended: text(data, 'recommended'),
    fallback: text(data, 'fallback'),
    deliverableDescription: text(data, 'deliverableDescription'),
    automatedNotApplicable: text(data, 'automatedNotApplicable'),
    manualSteps: texts(data, 'manualSteps'),
    manualEvidence: texts(data, 'manualEvidence'),
    manualNotApplicable: text(data, 'manualNotApplicable'),
    acceptanceWorkflow: texts(data, 'acceptanceWorkflow'),
    skills: Array.from({ length: skillCount }, (_, index) => {
      const row = blankSkill();
      for (const key of SKILL_KEYS) row[key] = skillColumns[key][index] ?? '';
      return row;
    }),
  };
}

/** Native submission turns line breaks into CRLF; keep the bytes a person typed. */
const normalized = (value: string) => value.replace(/\r\n?/g, '\n');
const optional = (value: string) => (value.trim() ? normalized(value) : null);
const items = (values: string[]) => values.filter((value) => value.trim()).map(normalized);

export type RequirementsBuild =
  | { ok: true; expectedRevision: number; requirements: TaskPlanningRequirements }
  | { ok: false; message: string; field?: RequirementsField };

/**
 * Builds the requirements object from the form and the quest as saved now. Blank list
 * items and blank skill rows are dropped; the server's parser and completeness check
 * judge the rest, so the form adds no rule of its own beyond its own controls.
 */
export function buildRequirements(
  values: RequirementsFormValues,
  saved: { fields: TaskRevisionFields; modelRequirement: TaskModelRequirement | null },
): RequirementsBuild {
  const expectedRevision = Number(values.expectedRevision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
    return { ok: false, message: 'Reload the quest before saving its requirements.' };
  const models = shownModels(saved.modelRequirement);
  if (values.modelsShown !== JSON.stringify(models))
    return {
      ok: false,
      field: 'models',
      message: 'The permitted models changed after you opened this form. Your entries are kept. Reload to plan the saved models.',
    };
  if (values.efforts.length !== models.length)
    return { ok: false, field: 'models', message: 'Choose an effort for every permitted model.' };
  const allowed: PlanningModelChoice[] = [];
  for (const [index, item] of models.entries()) {
    const effort = values.efforts[index] as TaskEffortLevel;
    if (!effortsFrom(item.minEffort).includes(effort))
      return { ok: false, field: 'models', message: `Choose an effort at or above the minimum for ${item.model}.` };
    allowed.push({ provider: item.provider, model: item.model, effort });
  }
  const pick = (value: string): PlanningModelChoice | null | undefined => {
    if (value === '') return null;
    const index = Number(value);
    return Number.isInteger(index) ? allowed[index] : undefined;
  };
  const recommended = pick(values.recommended);
  const fallback = pick(values.fallback);
  if (recommended === undefined || fallback === undefined)
    return { ok: false, field: 'models', message: 'Choose the recommended and fallback models from the permitted list.' };
  if (recommended && fallback && sameChoice(recommended, fallback))
    return { ok: false, field: 'models', message: 'Choose a fallback that is a different model from the recommendation.' };
  const { fields } = saved;
  const description = normalized(values.deliverableDescription);
  const skills = values.skills
    .filter((row) => SKILL_KEYS.some((key) => row[key].trim()))
    .map((row) => ({
      name: row.name.trim(),
      repositoryUrl: row.repositoryUrl.trim(),
      commitSha: row.commitSha.trim(),
      path: row.path.trim(),
      downloadUrl: row.downloadUrl.trim(),
    }));
  if (skills.length > REQUIREMENT_SKILLS_MAX)
    return { ok: false, field: 'skills', message: `List at most ${REQUIREMENT_SKILLS_MAX} skills.` };
  return {
    ok: true,
    expectedRevision,
    requirements: {
      schemaVersion: 1,
      repository: fields.repositoryId
        ? { connectionId: fields.repositoryId, baseBranch: optional(values.baseBranch.trim()), baseSha: fields.baseSha }
        : null,
      models: allowed.length ? { recommended, fallback, allowed } : null,
      deliverable:
        fields.expectedArtifactType || description.trim()
          ? { kind: fields.expectedArtifactType ?? '', description }
          : null,
      verification: {
        automated: { commands: [...fields.requiredCommands], notApplicableReason: optional(values.automatedNotApplicable) },
        manual: {
          steps: items(values.manualSteps),
          evidence: items(values.manualEvidence),
          notApplicableReason: optional(values.manualNotApplicable),
        },
      },
      acceptanceWorkflow: items(values.acceptanceWorkflow),
      requiredSkills: skills,
    },
  };
}

/** Names the form control behind a parser path such as `requirements.verification.manual.steps[0]`. */
export function requirementsFieldFor(argument: unknown): RequirementsField | undefined {
  if (typeof argument !== 'string') return undefined;
  const path = argument.replace(/^requirements\./, '');
  if (path.startsWith('repository')) return 'baseBranch';
  if (path.startsWith('models')) return 'models';
  if (path.startsWith('deliverable')) return 'deliverableDescription';
  if (path.startsWith('verification.automated')) return 'automated';
  if (path.startsWith('verification')) return 'manual';
  if (path.startsWith('acceptanceWorkflow')) return 'acceptanceWorkflow';
  if (path.startsWith('requiredSkills')) return 'skills';
  return undefined;
}

export function requirementsUncertain(data: FormData): RequirementsFormState {
  return {
    status: 'uncertain',
    values: readRequirementsValues(data),
    message: 'The server did not confirm the save. Your entries are kept. Check the saved quest in another tab before retrying.',
  };
}

const SKILL_LABELS: Record<string, string> = {
  name: 'name',
  repositoryUrl: 'repository URL',
  commitSha: 'commit',
  path: 'file path',
  downloadUrl: 'download URL',
};
const PATH_LABELS: [RegExp, (match: RegExpMatchArray) => string][] = [
  [/^repository\.baseBranch$/, () => 'Base branch'],
  [/^deliverable\.description$/, () => 'Deliverable'],
  [/^verification\.automated\.notApplicableReason$/, () => 'Why automated checks do not apply'],
  [/^verification\.manual\.notApplicableReason$/, () => 'Why manual checks do not apply'],
  [/^verification\.manual\.steps(?:\[(\d+)\])?$/, (m) => (m[1] ? `Manual check ${Number(m[1]) + 1}` : 'Manual checks')],
  [/^verification\.manual\.evidence(?:\[(\d+)\])?$/, (m) => (m[1] ? `Evidence ${Number(m[1]) + 1}` : 'Evidence')],
  [/^acceptanceWorkflow(?:\[(\d+)\])?$/, (m) => (m[1] ? `Acceptance step ${Number(m[1]) + 1}` : 'Acceptance steps')],
  [/^requiredSkills\[(\d+)\]\.(\w+)$/, (m) => `Skill ${Number(m[1]) + 1} ${SKILL_LABELS[m[2]!] ?? m[2]}`],
  [/^requiredSkills$/, () => 'Skills'],
  [/^planningRequirements$/, () => 'The requirements'],
];

/** The parser says `verification.manual.steps[0]: must …`; name the control instead of the path. */
export function requirementsMessage(message: string): string {
  const split = /^([A-Za-z.[\]0-9]+): (.*)$/s.exec(message);
  if (!split) return message;
  for (const [pattern, label] of PATH_LABELS) {
    const match = split[1]!.match(pattern);
    if (match) return `${label(match)} ${split[2]}.`.replace(/\.\.$/, '.');
  }
  return message;
}
