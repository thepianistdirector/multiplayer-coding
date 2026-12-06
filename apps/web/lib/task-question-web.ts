import { randomUUID } from 'node:crypto';
import { DomainError, isDomainError } from '@multiplayer/domain';
import type { AppContract, TaskQuestionView, TaskQuestionDecisionView } from '@multiplayer/server';
import {
  parseAskForm,
  parseAnswerForm,
  type AskDraft,
  type AnswerDraft,
  type QuestionActionState,
  type TaskQuestionAnswerDto,
  type TaskQuestionDto,
  type TaskQuestionsData,
  type QuestionReadState,
} from './task-question-form';

type Workspace = Awaited<ReturnType<AppContract['loadProjectWorkspace']>>;
type Actor = { id: string; username: string } | null;
type Scope = { slug: string; taskId: string };
type Result<D> = QuestionActionState<D> | { status: 'saved'; questionId: string };
const MOMENT = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});
const at = (time: number) => `${MOMENT.format(new Date(time))} UTC`;

function answerDto(
  answer: TaskQuestionDecisionView,
  slug: string,
  names: ReadonlyMap<string, string>,
): TaskQuestionAnswerDto {
  return {
    id: answer.id,
    sequence: answer.sequence,
    disposition: answer.disposition,
    answer: answer.answer,
    by: names.get(answer.recordedBy) ?? 'Unknown',
    at: at(answer.recordedAt),
    atIso: new Date(answer.recordedAt).toISOString(),
    poll:
      answer.citation === null
        ? null
        : {
            href: `/p/${encodeURIComponent(slug)}/proposals/${encodeURIComponent(answer.citation.proposalId)}`,
            revision: answer.citation.revision,
            status: answer.citation.status === 'DECIDED_APPROVED' ? 'Approved' : 'Rejected',
            optionKey: answer.citation.approvedOptionKey,
          },
  };
}
export function taskQuestionDto(
  question: TaskQuestionView,
  slug: string,
  workspace: Pick<Workspace, 'members' | 'channels'>,
): TaskQuestionDto {
  const names = new Map(workspace.members.map((member) => [member.userId, member.displayName]));
  const channel = workspace.channels.find((item) => item.id === question.channelId);
  return {
    id: question.id,
    taskRevision: question.taskRevision,
    currentTaskRevision: question.currentTaskRevision,
    matchesCurrentTaskRevision: question.matchesCurrentTaskRevision,
    question: question.question,
    blockedWork: question.blockedWork,
    contextUrl: question.contextUrl,
    channel: channel
      ? {
          name: channel.name,
          href: `/p/${encodeURIComponent(slug)}/channels/${encodeURIComponent(channel.id)}`,
        }
      : null,
    askedBy: names.get(question.createdBy) ?? 'Unknown',
    askedAt: at(question.createdAt),
    askedAtIso: new Date(question.createdAt).toISOString(),
    decisionRevision: question.decisionRevision,
    latest: question.latestDecision ? answerDto(question.latestDecision, slug, names) : null,
  };
}
export function parseTaskQuestionQuery(query: Record<string, string | string[] | undefined>) {
  const single = (key: string, limit: number): string | undefined => {
    const value = query[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value || value.length > limit)
      throw new DomainError('INVALID_INPUT', 'Invalid question selection');
    return value;
  };
  const question = single('question', 300);
  const history = single('history', 1);
  const questionsAfter = single('questionsAfter', 2048);
  const historyAfter = single('historyAfter', 2048);
  if (
    (question !== undefined && !/^[A-Za-z0-9_-]+$/.test(question)) ||
    (history !== undefined && (history !== '1' || question === undefined)) ||
    (historyAfter !== undefined && history !== '1')
  )
    throw new DomainError('INVALID_INPUT', 'Invalid question selection');
  return { question, showingHistory: history === '1', questionsAfter, historyAfter };
}
function sameTask(question: TaskQuestionView, taskId: string): TaskQuestionView {
  if (question.taskId !== taskId) throw new DomainError('NOT_FOUND', 'Not found');
  return question;
}
/** The caller has authorized the task and supplies its already-scoped workspace read. */
export async function loadTaskQuestionSection(
  app: AppContract,
  scope: Scope,
  actor: Actor,
  taskRevision: number,
  workspace: Workspace,
  rawQuery: Record<string, string | string[] | undefined>,
): Promise<TaskQuestionsData> {
  const viewerId = actor?.id ?? null;
  const query = parseTaskQuestionQuery(rawQuery);
  const [page, selected, caps] = await Promise.all([
    app.listTaskQuestions(scope.slug, scope.taskId, viewerId, {
      limit: 25,
      ...(query.questionsAfter ? { after: query.questionsAfter } : {}),
    }),
    query.question
      ? app
          .getTaskQuestion(scope.slug, query.question, viewerId)
          .then((q) => sameTask(q, scope.taskId))
      : null,
    viewerId ? app.capabilitiesFor(viewerId, workspace.project) : null,
  ]);
  const history =
    selected && query.showingHistory
      ? await app.listTaskQuestionDecisions(scope.slug, selected.id, viewerId, {
          limit: 25,
          ...(query.historyAfter ? { after: query.historyAfter } : {}),
        })
      : null;
  const names = new Map(workspace.members.map((member) => [member.userId, member.displayName]));
  const canAsk = caps?.has('channel.write') ?? false;
  const canAnswer = caps?.has('proposal.decide') ?? false;
  return {
    ...scope,
    questions: page.items.map((q) => taskQuestionDto(q, scope.slug, workspace)),
    questionsNext: page.hasMore ? page.nextCursor : null,
    selected: selected ? taskQuestionDto(selected, scope.slug, workspace) : null,
    history: history
      ? {
          items: history.items.map((a) => answerDto(a, scope.slug, names)),
          next: history.hasMore ? history.nextCursor : null,
        }
      : null,
    questionsAfter: query.questionsAfter,
    historyAfter: query.historyAfter,
    showingHistory: query.showingHistory,
    canAsk,
    canAnswer,
    ask:
      canAsk && actor
        ? {
            taskRevision,
            expectedUsername: actor.username,
            nonce: randomUUID(),
            channels: workspace.channels.map((c) => ({ id: c.id, name: c.name })),
          }
        : null,
    answer:
      canAnswer && selected && actor
        ? {
            questionId: selected.id,
            expectedDecisionRevision: selected.decisionRevision,
            expectedUsername: actor.username,
            nonce: randomUUID(),
          }
        : null,
  };
}
function rejected<D>(draft: D, error: unknown): QuestionActionState<D> {
  const code = isDomainError(error) ? error.code : null;
  if (code === 'CONFLICT')
    return {
      status: 'rejected',
      draft,
      reason: 'conflict',
      message: 'This submission conflicts with the saved record.',
    };
  if (code === 'NOT_FOUND' || code === 'FORBIDDEN' || code === 'PRIVATE_PROJECT')
    return {
      status: 'rejected',
      draft,
      reason: 'unavailable',
      message: 'This submission is unavailable.',
    };
  // Once dispatched, even a delivered validation error must not unlock an earlier uncertain attempt.
  if (code === 'INVALID_INPUT' || code === 'INVALID_STATE')
    return {
      status: 'rejected',
      draft,
      reason: 'invalid',
      message: 'This submission was not accepted. Check the saved record.',
    };
  return {
    status: 'rejected',
    draft,
    reason: 'unconfirmed',
    message: 'This submission could not be confirmed.',
  };
}
export async function runAskQuestion(
  app: AppContract,
  actor: Actor,
  scope: Scope,
  data: FormData,
): Promise<Result<AskDraft>> {
  const parsed = parseAskForm(data, scope.taskId);
  if (!parsed.ok) return { status: 'invalid', draft: parsed.draft, errors: parsed.errors };
  if (!actor || actor.username !== parsed.draft.expectedUsername)
    return rejected(parsed.draft, new DomainError('FORBIDDEN', 'Unavailable'));
  const actorId = actor.id;
  try {
    // No preflight revision check: the native replay receipt is deliberately checked first.
    const question = await app.createTaskQuestion(actorId, scope.slug, parsed.input);
    return { status: 'saved', questionId: question.id };
  } catch (error) {
    return rejected(parsed.draft, error);
  }
}
export async function runRecordAnswer(
  app: AppContract,
  actor: Actor,
  scope: Scope,
  questionId: string,
  origin: string,
  data: FormData,
): Promise<Result<AnswerDraft>> {
  const parsed = parseAnswerForm(data, scope.slug, origin);
  if (!parsed.ok) return { status: 'invalid', draft: parsed.draft, errors: parsed.errors };
  if (!actor || actor.username !== parsed.draft.expectedUsername)
    return rejected(parsed.draft, new DomainError('FORBIDDEN', 'Unavailable'));
  const actorId = actor.id;
  try {
    sameTask(await app.getTaskQuestion(scope.slug, questionId, actorId), scope.taskId);
    const result = await app.recordTaskQuestionDecision(
      actorId,
      scope.slug,
      questionId,
      parsed.input,
    );
    // The old replay receipt may precede a newer answer. The destination reads current state.
    return { status: 'saved', questionId: result.question.id };
  } catch (error) {
    return rejected(parsed.draft, error);
  }
}
export async function readTaskQuestionState(
  app: AppContract,
  actor: Actor,
  scope: Scope,
  questionId: string | null,
  expectedUsername: string,
): Promise<QuestionReadState> {
  if (!actor || actor.username !== expectedUsername)
    return { status: 'failed', message: 'The saved record is unavailable.' };
  const actorId = actor.id;
  try {
    const [{ task }, question, workspace] = await Promise.all([
      app.getScopedTask(scope.slug, scope.taskId, actorId),
      questionId
        ? app
            .getTaskQuestion(scope.slug, questionId, actorId)
            .then((q) => sameTask(q, scope.taskId))
        : null,
      app.loadProjectWorkspace(scope.slug, actorId),
    ]);
    const caps = await app.capabilitiesFor(actorId, workspace.project);
    return {
      status: 'loaded',
      taskRevision: task.revision,
      question: question ? taskQuestionDto(question, scope.slug, workspace) : null,
      canSubmit: caps.has(questionId === null ? 'channel.write' : 'proposal.decide'),
    };
  } catch {
    return { status: 'failed', message: 'The saved record could not be loaded.' };
  }
}
