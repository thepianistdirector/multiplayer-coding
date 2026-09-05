import type { TaskRevisionFields } from '@multiplayer/domain';

export type TaskEditField = 'title' | 'goal' | 'body' | 'acceptanceCriteria';
export type TaskEditValues = {
  expectedRevision: string;
  title: string;
  goal: string;
  body: string;
  acceptanceCriteria: string[];
};
export type TaskEditState =
  | { status: 'idle' }
  | { status: 'invalid'; values: TaskEditValues; errors: { field: TaskEditField; message: string }[] }
  | { status: 'rejected' | 'uncertain'; values: TaskEditValues; message: string };
export type TaskEditAction = (state: TaskEditState, data: FormData) => Promise<TaskEditState>;
export const TASK_EDIT_LIMITS = { title: 160, goal: 2000, body: 20000, acceptanceCriteria: 10000 };

export function initialTaskEditValues(revision: number, fields: TaskRevisionFields): TaskEditValues {
  return {
    expectedRevision: String(revision), title: fields.title, goal: fields.goal, body: fields.body,
    acceptanceCriteria: fields.acceptanceCriteria.length ? [...fields.acceptanceCriteria] : [''],
  };
}
export function readTaskEditValues(data: FormData): TaskEditValues {
  const text = (name: string) => { const value = data.get(name); return typeof value === 'string' ? value : ''; };
  return {
    expectedRevision: text('expectedRevision'), title: text('title'), goal: text('goal'), body: text('body'),
    acceptanceCriteria: data.getAll('acceptanceCriteria').map((value) => typeof value === 'string' ? value : ''),
  };
}
export function validateTaskEditValues(values: TaskEditValues):
  | { ok: true; expectedRevision: number; fields: Pick<TaskRevisionFields, 'title' | 'goal' | 'body' | 'acceptanceCriteria'> }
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
  const expectedRevision = /^\d+$/.test(values.expectedRevision) ? Number(values.expectedRevision) : Number.NaN;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
    errors.push({ field: 'title', message: 'The saved revision could not be read. Reload the task editor before saving.' });
  }
  return errors.length ? { ok: false, errors } : {
    ok: true, expectedRevision,
    fields: { title: values.title.trim(), goal: values.goal, body: values.body, acceptanceCriteria: [...values.acceptanceCriteria] },
  };
}
export function taskEditUncertain(data: FormData): TaskEditState {
  return { status: 'uncertain', values: readTaskEditValues(data), message: 'The server did not confirm the save. Your entries are kept. Check the saved task in another tab before retrying.' };
}
