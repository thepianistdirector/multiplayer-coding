import type { TaskRevisionFields } from '@multiplayer/domain';

export const TASK_EDIT_SCOPE_FIELDS = ['allowedPaths', 'prohibitedPaths', 'requiredCommands'] as const;
export type TaskEditScopeField = (typeof TASK_EDIT_SCOPE_FIELDS)[number];
export type TaskEditField = 'title' | 'goal' | 'body' | 'acceptanceCriteria' | TaskEditScopeField | 'baseSha' | 'expectedArtifactType';
export type TaskEditValues = {
  expectedRevision: string;
  title: string;
  goal: string;
  body: string;
  acceptanceCriteria: string[];
  allowedPaths: string[];
  prohibitedPaths: string[];
  requiredCommands: string[];
  /** null: the form did not submit this field, so the saved value is kept. The repository is never read from the form. */
  baseSha: string | null;
  expectedArtifactType: string | null;
};
export type TaskEditState =
  | { status: 'idle' }
  | { status: 'invalid'; values: TaskEditValues; errors: { field: TaskEditField; message: string }[] }
  | { status: 'rejected' | 'uncertain'; values: TaskEditValues; message: string };
export type TaskEditAction = (state: TaskEditState, data: FormData) => Promise<TaskEditState>;
export const TASK_EDIT_LIMITS = { title: 160, goal: 2000, body: 20000, acceptanceCriteria: 10000, allowedPaths: 10000, prohibitedPaths: 10000, requiredCommands: 10000, expectedArtifactType: 160 };

export function initialTaskEditValues(revision: number, fields: TaskRevisionFields): TaskEditValues {
  return {
    expectedRevision: String(revision), title: fields.title, goal: fields.goal, body: fields.body,
    acceptanceCriteria: fields.acceptanceCriteria.length ? [...fields.acceptanceCriteria] : [''],
    allowedPaths: [...fields.allowedPaths], prohibitedPaths: [...fields.prohibitedPaths], requiredCommands: [...fields.requiredCommands],
    baseSha: fields.baseSha ?? '', expectedArtifactType: fields.expectedArtifactType ?? '',
  };
}
export function readTaskEditValues(data: FormData): TaskEditValues {
  const text = (name: string) => { const value = data.get(name); return typeof value === 'string' ? value : ''; };
  return {
    expectedRevision: text('expectedRevision'), title: text('title'), goal: text('goal'), body: text('body'),
    acceptanceCriteria: data.getAll('acceptanceCriteria').map((value) => typeof value === 'string' ? value : ''),
    allowedPaths: data.getAll('allowedPaths').map((value) => typeof value === 'string' ? value : ''),
    prohibitedPaths: data.getAll('prohibitedPaths').map((value) => typeof value === 'string' ? value : ''),
    requiredCommands: data.getAll('requiredCommands').map((value) => typeof value === 'string' ? value : ''),
    baseSha: data.has('baseSha') ? text('baseSha') : null,
    expectedArtifactType: data.has('expectedArtifactType') ? text('expectedArtifactType') : null,
  };
}
export function validateTaskEditValues(values: TaskEditValues, saved?: Pick<TaskRevisionFields, 'baseSha'>):
  | { ok: true; expectedRevision: number; fields: Pick<TaskRevisionFields, 'title' | 'goal' | 'body' | 'acceptanceCriteria' | TaskEditScopeField> & Partial<Pick<TaskRevisionFields, 'baseSha' | 'expectedArtifactType'>> }
  | { ok: false; errors: { field: TaskEditField; message: string }[] } {
  const errors: { field: TaskEditField; message: string }[] = [];
  const labels = { title: 'title', goal: 'goal', body: 'work instructions' };
  for (const field of ['title', 'goal', 'body'] as const) {
    if (!values[field].trim()) errors.push({ field, message: `Enter the ${labels[field]}.` });
    else if (values[field].length > TASK_EDIT_LIMITS[field]) errors.push({ field, message: `Keep the ${labels[field]} to ${TASK_EDIT_LIMITS[field]} characters.` });
  }
  if (!values.acceptanceCriteria.length || values.acceptanceCriteria.some((value) => !value.trim())) {
    errors.push({ field: 'acceptanceCriteria', message: 'Add at least one acceptance criterion. Fill or remove each empty item.' });
  } else if (values.acceptanceCriteria.join('\n').length > TASK_EDIT_LIMITS.acceptanceCriteria) {
    errors.push({ field: 'acceptanceCriteria', message: 'Keep acceptance criteria to 10000 characters in total.' });
  }
  for (const field of TASK_EDIT_SCOPE_FIELDS) {
    if (values[field].join('\n').length > TASK_EDIT_LIMITS[field]) errors.push({ field, message: 'Keep this field to 10000 characters in total.' });
  }
  // A resubmitted saved value is left out of the update, so the saved one stays byte for byte:
  // older tasks may hold a value saved before this check (through MCP, with any spacing).
  const unchanged = saved !== undefined && values.baseSha === (saved.baseSha ?? '');
  const baseSha = unchanged ? null : (values.baseSha?.trim() ?? null);
  if (baseSha && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(baseSha)) {
    errors.push({ field: 'baseSha', message: 'Enter the full base commit SHA (40 or 64 hex characters), or leave it empty.' });
  }
  if ((values.expectedArtifactType?.trim().length ?? 0) > TASK_EDIT_LIMITS.expectedArtifactType) {
    errors.push({ field: 'expectedArtifactType', message: `Keep the deliverable kind to ${TASK_EDIT_LIMITS.expectedArtifactType} characters.` });
  }
  const expectedRevision = /^\d+$/.test(values.expectedRevision) ? Number(values.expectedRevision) : Number.NaN;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
    errors.push({ field: 'title', message: 'The saved revision could not be read. Reload the quest editor before saving.' });
  }
  return errors.length ? { ok: false, errors } : {
    ok: true, expectedRevision,
    fields: { title: values.title.trim(), goal: values.goal, body: values.body, acceptanceCriteria: [...values.acceptanceCriteria],
      allowedPaths: values.allowedPaths.filter((value) => value.trim()),
      prohibitedPaths: values.prohibitedPaths.filter((value) => value.trim()),
      requiredCommands: values.requiredCommands.filter((value) => value.trim()),
      ...(baseSha === null ? {} : { baseSha: baseSha || null }),
      ...(values.expectedArtifactType === null ? {} : { expectedArtifactType: values.expectedArtifactType.trim() || null }),
    },
  };
}
export function taskEditUncertain(data: FormData): TaskEditState {
  return { status: 'uncertain', values: readTaskEditValues(data), message: 'The server did not confirm the save. Your entries are kept. Check the saved quest in another tab before retrying.' };
}

/** Native form submission normalizes line endings; retain saved bytes for unchanged scope items. */
export function preserveTaskScopeText(saved: TaskRevisionFields, edited: TaskRevisionFields): TaskRevisionFields {
  const normalized = (value: string) => value.replace(/\r\n?/g, '\n');
  const result = { ...edited };
  for (const field of TASK_EDIT_SCOPE_FIELDS) {
    const consumed = new Set<number>();
    result[field] = edited[field].map((value, index) => {
      const matches = (previous: string, position: number) => !consumed.has(position) && normalized(previous) === normalized(value);
      const samePosition = saved[field][index];
      const match = samePosition !== undefined && matches(samePosition, index)
        ? index
        : saved[field].findIndex(matches);
      if (match === -1) return value;
      consumed.add(match);
      return saved[field][match]!;
    });
  }
  return result;
}
