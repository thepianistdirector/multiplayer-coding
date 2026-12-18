import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_BUDGETS, GAUNTLET_SIZE_CLASSES, type GauntletSizeClass, type TaskRevisionFields } from '@multiplayer/domain';

export const TASK_CREATE_FIELDS = ['title', 'goal', 'body', 'acceptanceCriteria', 'allowedPaths', 'prohibitedPaths', 'requiredCommands', 'sizeClass'] as const;
export type TaskCreateField = (typeof TASK_CREATE_FIELDS)[number];
export type TaskCreateValues = Record<TaskCreateField, string>;
export type TaskCreateError = { field: TaskCreateField; message: string };
export type TaskCreateState =
  | { status: 'idle' }
  | { status: 'invalid'; values: TaskCreateValues; errors: TaskCreateError[] }
  | { status: 'rejected' | 'uncertain'; values: TaskCreateValues; message: string };

export const TASK_CREATE_LIMITS: Record<TaskCreateField, number> = {
  title: 160, goal: 2000, body: 20000, acceptanceCriteria: 10000,
  allowedPaths: 10000, prohibitedPaths: 10000, requiredCommands: 10000, sizeClass: 1,
};

export function emptyTaskCreateValues(): TaskCreateValues {
  return { title: '', goal: '', body: '', acceptanceCriteria: '', allowedPaths: '', prohibitedPaths: '', requiredCommands: '', sizeClass: '' };
}

export function readTaskCreateValues(formData: FormData): TaskCreateValues {
  const values = emptyTaskCreateValues();
  for (const field of TASK_CREATE_FIELDS) {
    const value = formData.get(field);
    values[field] = typeof value === 'string' ? value : '';
  }
  return values;
}

function lines(value: string): string[] {
  return value.split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean);
}

type TextField = 'title' | 'goal' | 'body';
export type TaskCreateBrief = Record<TextField, string> & Record<Exclude<TaskCreateField, TextField | 'sizeClass'>, string[]>
  & { sizeClass: GauntletSizeClass; budget: number };

/**
 * The entries as a contributor would receive them: the one reading that both submission and the
 * preview use, so they trim and split lines alike. It validates nothing and never throws.
 */
export function taskCreateBrief(values: TaskCreateValues): TaskCreateBrief {
  const sizeClass = GAUNTLET_SIZE_CLASSES.find((size) => size === values.sizeClass) ?? GAUNTLET_DEFAULT_SIZE_CLASS;
  return {
    title: values.title.trim(), goal: values.goal, body: values.body,
    acceptanceCriteria: lines(values.acceptanceCriteria), allowedPaths: lines(values.allowedPaths),
    prohibitedPaths: lines(values.prohibitedPaths), requiredCommands: lines(values.requiredCommands),
    sizeClass, budget: GAUNTLET_SIZE_BUDGETS[sizeClass],
  };
}

/**
 * `repositoryId` is the project's connected repository (its Tanduna connection id), read on the
 * server at submit time. The Gauntlet only treats a pull request as this quest's when the quest
 * names the repository it was opened in, so a task saved without one could never pass.
 */
export function validateTaskCreateValues(values: TaskCreateValues, repositoryId: string | null = null):
  | { ok: true; fields: TaskRevisionFields }
  | { ok: false; errors: TaskCreateError[] } {
  const errors: TaskCreateError[] = [];
  const required: Partial<Record<TaskCreateField, string>> = {
    title: 'Give the quest a title.',
    goal: 'Describe the outcome you want.',
    body: 'Add the work instructions.',
    acceptanceCriteria: 'Add at least one acceptance criterion, one per line.',
  };
  for (const field of TASK_CREATE_FIELDS) {
    if (!values[field].trim() && required[field]) errors.push({ field, message: required[field]! });
    else if (values[field].length > TASK_CREATE_LIMITS[field]) {
      errors.push({ field, message: `Keep this field to ${TASK_CREATE_LIMITS[field].toLocaleString('en-US')} characters.` });
    }
  }
  if (errors.length) return { ok: false, errors };
  const { sizeClass: _sizeClass, budget: _budget, ...brief } = taskCreateBrief(values);
  return {
    ok: true,
    fields: {
      ...brief,
      repositoryId,
      baseSha: null,
      networkPolicy: 'none',
      secretScope: [],
      maxExecutionPermissions: ['workspace-write'],
      expectedArtifactType: 'pull_request',
    },
  };
}

export function taskCreateUncertain(formData: FormData): TaskCreateState {
  return {
    status: 'uncertain',
    values: readTaskCreateValues(formData),
    message: 'The server did not confirm whether the quest was saved. Check the quest list before trying again to avoid creating a duplicate. Your entries are kept below.',
  };
}
