export type TaskActionState = { status: 'idle' } | { status: 'error'; message: string };
export type TaskFormAction = (
  state: TaskActionState,
  formData: FormData,
) => Promise<TaskActionState>;
