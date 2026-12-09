import type { AppContract, SupersedeLegacyTaskInput, TaskSupersession } from '@multiplayer/server';
import { isDomainError } from '@multiplayer/domain';
import { isFrameworkControlError } from './conversation-form';

type Task = Awaited<ReturnType<AppContract['getScopedTask']>>['task'];
type Publication = Awaited<ReturnType<AppContract['getScopedTaskView']>>['task']['publication'];
export type SupersessionExpected = SupersedeLegacyTaskInput['expected'];
export type ReplacementPlan = {
  id: string;
  proposalId: string;
  title: string;
  publishedAt: number;
};
export type ReplacementPage = {
  plans: ReplacementPlan[];
  nextCursor: string | null;
  reset: boolean;
};
export type SupersessionTaskView = {
  id: string;
  title: string;
  revision: number;
  expected: SupersessionExpected | null;
  supersession: TaskSupersession | null;
  eligible: boolean;
};
export type SupersessionValues = {
  expected: SupersessionExpected | null;
  replacementPublicationId: string;
  reason: string;
};
export type SupersessionResult =
  | { status: 'saved'; supersession: TaskSupersession }
  | { status: 'invalid' | 'rejected' | 'uncertain'; message: string; values: SupersessionValues };
export type SupersessionReadResult<T> = { ok: true; value: T } | { ok: false; error: string };
export interface SupersessionActions {
  submit(previous: SupersessionResult | null, data: FormData): Promise<SupersessionResult>;
  list(cursor: string | null): Promise<SupersessionReadResult<ReplacementPage>>;
  reload(): Promise<SupersessionReadResult<SupersessionTaskView>>;
}
export function legacyTaskCanBeSuperseded(task: Task, publication: Publication): boolean {
  return (
    !task.supersession &&
    !task.claim &&
    (task.status === 'BACKLOG' || task.status === 'READY') &&
    publication?.state === 'LEGACY_UNREVIEWED' &&
    publication.publicationId === null
  );
}
export function supersessionTaskView(task: Task, publication: Publication): SupersessionTaskView {
  return {
    id: task.id,
    title: task.title,
    revision: task.revision,
    expected:
      task.status === 'BACKLOG' || task.status === 'READY'
        ? {
            revisionId: task.revisionId,
            revisionHash: task.revisionHash,
            status: task.status,
            modelRequirement: task.modelRequirement ?? null,
          }
        : null,
    supersession: task.supersession ?? null,
    eligible: legacyTaskCanBeSuperseded(task, publication),
  };
}
export function replacementPlanPage(
  page: Awaited<ReturnType<AppContract['listPublishedTaskPlans']>>,
): ReplacementPage {
  return {
    plans: page.plans
      .filter((plan) => plan.status === 'PUBLISHED' && plan.publishedAt !== null)
      .map((plan) => ({
        id: plan.id,
        proposalId: plan.proposalId,
        title: plan.request.snapshot.approval.title,
        publishedAt: plan.publishedAt!,
      })),
    nextCursor: page.nextCursor,
    reset: page.reset,
  };
}
const field = (data: FormData, name: string): string =>
  typeof data.get(name) === 'string' ? (data.get(name) as string) : '';
export function readSupersessionValues(data: FormData): SupersessionValues {
  let expected: SupersessionExpected | null = null;
  try {
    const value = JSON.parse(field(data, 'expected'));
    if (
      value &&
      typeof value.revisionId === 'string' &&
      typeof value.revisionHash === 'string' &&
      (value.status === 'BACKLOG' || value.status === 'READY') &&
      Object.hasOwn(value, 'modelRequirement')
    )
      expected = value;
  } catch {
    /* Recover with an explicit saved-task reload. */
  }
  return {
    expected,
    replacementPublicationId: field(data, 'replacementPublicationId'),
    reason: field(data, 'reason'),
  };
}
export function supersessionUncertain(data: FormData): SupersessionResult {
  return {
    status: 'uncertain',
    values: readSupersessionValues(data),
    message:
      'The server did not confirm this change. Your selection and reason are kept. Reload the saved quest to check its status before retrying.',
  };
}
export interface SupersessionDependencies {
  read(): Promise<{ project: { visibility: string }; task: Task }>;
  allowed(): Promise<boolean>;
  update(input: SupersedeLegacyTaskInput): Promise<Task>;
  persist(): Promise<void>;
  revalidate(): void;
}
export async function submitTaskSupersession(
  taskId: string,
  data: FormData,
  deps: SupersessionDependencies,
): Promise<SupersessionResult> {
  const values = readSupersessionValues(data);
  const reject = (
    message: string,
    status: 'invalid' | 'rejected' = 'rejected',
  ): SupersessionResult => ({ status, values, message });
  try {
    const view = await deps.read();
    if (view.project.visibility !== 'PUBLIC' || !(await deps.allowed()))
      return reject('A maintainer can supersede an eligible legacy quest in a public project.');
    if (!values.expected)
      return reject(
        'The original saved revision could not be read. Reload the saved quest before continuing.',
      );
    if (!values.replacementPublicationId)
      return reject('Select a published replacement plan.', 'invalid');
    const points = Array.from(values.reason);
    if (
      !values.reason.trim() ||
      points.length > 2000 ||
      points.some(
        (point) =>
          point === '\0' ||
          (point.length === 1 && point.charCodeAt(0) >= 0xd800 && point.charCodeAt(0) <= 0xdfff),
      )
    )
      return reject('Enter a reason of 1–2,000 characters.', 'invalid');
    await deps.update({
      taskId,
      expected: values.expected,
      replacementPublicationId: values.replacementPublicationId,
      reason: values.reason,
    });
    await deps.persist();
    deps.revalidate();
    const saved = (await deps.read()).task;
    if (
      saved.status !== 'CANCELLED' ||
      !saved.supersession ||
      saved.supersession.kind === 'closed' ||
      saved.supersession.replacementPublicationId !== values.replacementPublicationId ||
      saved.supersession.reason !== values.reason
    )
      return supersessionUncertain(data);
    return { status: 'saved', supersession: saved.supersession };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    if (isDomainError(error))
      return reject(
        error.code === 'CONFLICT'
          ? 'The quest changed or was superseded after you opened it. Your selection and reason are kept. Compare the saved quest, then reload before continuing.'
          : error.message,
      );
    return supersessionUncertain(data);
  }
}
