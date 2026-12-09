import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  taskQuestionPath,
  type AnswerDraft,
  type AskDraft,
  type Disposition,
  type QuestionAction,
  type TaskQuestionAnswerDto,
  type TaskQuestionDto,
  type TaskQuestionsData,
} from '../../lib/task-question-form';
import { Group } from './LocationBar';
import { Tag } from './Tag';
import { AnswerQuestionForm, AskQuestionForm, type ReadQuestionState } from './TaskQuestionForms';

export interface TaskQuestionActions {
  ask: QuestionAction<AskDraft> | null;
  askRead: ReadQuestionState | null;
  record: QuestionAction<AnswerDraft> | null;
  answerRead: ReadQuestionState | null;
}

const TONE: Record<Disposition, 'accent' | 'success' | 'danger'> = {
  WAIT: 'accent',
  CONTINUE: 'success',
  STOP: 'danger',
};
const LABEL: Record<Disposition, string> = { WAIT: 'Wait', CONTINUE: 'Continue', STOP: 'Stop' };
const ANCHOR = 'outline-none scroll-mt-36 md:scroll-mt-20';

type Params = Record<string, string | undefined>;

function href(base: string, params: Params, hash: string): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined) search.set(key, value);
  const query = search.toString();
  return `${base}${query ? `?${query}` : ''}#${hash}`;
}

/** Exact saved prose: line breaks kept, long tokens wrap, nothing reinterpreted. */
function QuestionText({ value }: { value: string }) {
  return <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</p>;
}

/** Pending is the absence of a decision, never an implicit Wait. */
function DispositionTag({ disposition }: { disposition: Disposition | null }) {
  if (disposition === null) return <Tag tone="neutral">Pending</Tag>;
  return <Tag tone={TONE[disposition]}>{LABEL[disposition]}</Tag>;
}

function PollLink({ poll }: { poll: NonNullable<TaskQuestionAnswerDto['poll']> }) {
  return (
    <>
      {' · '}
      <Link href={poll.href} prefetch={false}>
        Poll
      </Link>{' '}
      rev {poll.revision} · {poll.status}
      {poll.optionKey !== null ? ` · ${poll.optionKey}` : ''}
    </>
  );
}

function AnswerBlock({ answer, lead }: { answer: TaskQuestionAnswerDto; lead?: ReactNode }) {
  return (
    <div className="td-box grid gap-2">
      {lead ? <div className="td-tags">{lead}</div> : null}
      <QuestionText value={answer.answer} />
      <p className="td-more !mt-0">
        {answer.by} · <time dateTime={answer.atIso}>{answer.at}</time>
        {answer.poll ? <PollLink poll={answer.poll} /> : null}
      </p>
    </div>
  );
}

function PageLinks({
  first,
  next,
  label,
}: {
  first: string | null;
  next: string | null;
  label: string;
}) {
  if (first === null && next === null) return null;
  return (
    <nav aria-label={label} className="td-more flex flex-wrap gap-4">
      {first !== null ? (
        <Link href={first} prefetch={false}>
          First
        </Link>
      ) : null}
      {next !== null ? (
        <Link href={next} prefetch={false}>
          Next
        </Link>
      ) : null}
    </nav>
  );
}

function QuestionArticle({
  question: q,
  data,
  actions,
  origin,
  selected,
}: {
  question: TaskQuestionDto;
  data: TaskQuestionsData;
  actions: TaskQuestionActions;
  origin: string;
  selected: boolean;
}) {
  const base = taskQuestionPath(data.slug, data.taskId);
  const keep = { questionsAfter: data.questionsAfter };
  const answerHref = href(base, { ...keep, question: q.id }, `q-${q.id}`);
  const historyHref = href(base, { ...keep, question: q.id, history: '1' }, `q-${q.id}-history`);
  const showHistory = selected && data.showingHistory && data.history !== null;
  // The current answer is always shown above; a history page only adds the rows that differ from it.
  const rows = showHistory ? data.history!.items.filter((row) => row.id !== q.latest?.id) : [];
  const answerForm =
    selected &&
    data.answer !== null &&
    data.answer.questionId === q.id &&
    actions.record !== null &&
    actions.answerRead !== null
      ? data.answer
      : null;

  return (
    <article
      id={`q-${q.id}`}
      tabIndex={-1}
      className={`${ANCHOR} grid gap-3`}
      aria-current={selected ? 'true' : undefined}
    >
      <div className="td-tags">
        <DispositionTag disposition={q.latest?.disposition ?? null} />
        {q.matchesCurrentTaskRevision ? null : (
          <>
            <Tag dot={false}>Earlier</Tag>
            <span className="td-more !mt-0">
              rev {q.taskRevision}, quest now rev {q.currentTaskRevision}
            </span>
          </>
        )}
      </div>
      <QuestionText value={q.question} />
      <div>
        <p className="td-more !mt-0 mb-1">Work</p>
        <QuestionText value={q.blockedWork} />
      </div>
      <p className="td-more !mt-0">
        Asked by {q.askedBy} · <time dateTime={q.askedAtIso}>{q.askedAt}</time>
        {q.channel ? (
          <>
            {' · '}
            <Link href={q.channel.href} title={q.channel.name} prefetch={false}>
              Chat
            </Link>
          </>
        ) : null}
        {q.contextUrl ? (
          <>
            {' · '}
            <a href={q.contextUrl} rel="noreferrer noopener">
              Context
            </a>
          </>
        ) : null}
      </p>
      {q.latest ? <AnswerBlock answer={q.latest} /> : null}
      {!selected ? (
        data.canAnswer ? (
          <p className="td-more !mt-0">
            <Link href={answerHref} prefetch={false}>
              Answer
            </Link>
          </p>
        ) : q.decisionRevision >= 2 ? (
          <p className="td-more !mt-0">
            <Link href={historyHref} prefetch={false}>
              History
            </Link>
          </p>
        ) : null
      ) : null}
      {selected && q.decisionRevision >= 2 && !data.showingHistory ? (
        <p className="td-more !mt-0">
          <Link href={historyHref} prefetch={false}>
            History
          </Link>
        </p>
      ) : null}
      {showHistory ? (
        <section aria-labelledby={`q-${q.id}-history`} className="grid gap-2">
          <h3 id={`q-${q.id}-history`} tabIndex={-1} className={`${ANCHOR} td-label !mb-0`}>
            History
          </h3>
          {rows.length > 0 ? (
            <ol className="m-0 grid list-none gap-2 p-0">
              {rows.map((row) => (
                <li key={row.id}>
                  <AnswerBlock
                    answer={row}
                    lead={
                      <>
                        <DispositionTag disposition={row.disposition} />
                        <span className="td-more !mt-0">#{row.sequence}</span>
                      </>
                    }
                  />
                </li>
              ))}
            </ol>
          ) : null}
          <PageLinks
            label="History pages"
            first={
              data.historyAfter
                ? href(base, { ...keep, question: q.id, history: '1' }, `q-${q.id}-history`)
                : null
            }
            next={
              data.history!.next !== null
                ? href(
                    base,
                    { ...keep, question: q.id, history: '1', historyAfter: data.history!.next },
                    `q-${q.id}-history`,
                  )
                : null
            }
          />
        </section>
      ) : null}
      {answerForm ? (
        <AnswerQuestionForm
          key={q.id}
          action={actions.record!}
          read={actions.answerRead!}
          slug={data.slug}
          taskId={data.taskId}
          questionId={answerForm.questionId}
          expectedDecisionRevision={answerForm.expectedDecisionRevision}
          nonce={answerForm.nonce}
          expectedUsername={answerForm.expectedUsername}
          origin={origin}
        />
      ) : null}
    </article>
  );
}

/**
 * Questions on the task page: the first bounded page, one selected question in
 * place, and an Ask disclosure for eligible askers. Every value is a plain scoped
 * DTO from the server; nothing here reads the task or workspace directly.
 */
export function TaskQuestions({
  data,
  actions,
  origin,
}: {
  data: TaskQuestionsData;
  actions: TaskQuestionActions;
  origin: string;
}) {
  const { questions, selected } = data;
  const ask =
    data.ask !== null &&
    actions.ask !== null &&
    actions.askRead !== null &&
    data.ask.channels.length > 0
      ? data.ask
      : null;
  if (questions.length === 0 && selected === null && ask === null) return null;
  const onPage = selected !== null && questions.some((q) => q.id === selected.id);
  const base = taskQuestionPath(data.slug, data.taskId);
  const selection = {
    question: selected?.id,
    history: data.showingHistory ? '1' : undefined,
    historyAfter: data.historyAfter,
  };
  const article = (q: TaskQuestionDto, isSelected: boolean) => (
    <QuestionArticle
      question={q}
      data={data}
      actions={actions}
      origin={origin}
      selected={isSelected}
    />
  );

  return (
    <Group id="questions-title" title="Questions" anchorTarget>
      {selected !== null && !onPage ? article(selected, true) : null}
      {questions.length > 0 ? (
        <ul
          className={`m-0 grid list-none gap-6 p-0 ${selected !== null && !onPage ? 'mt-6' : ''}`}
        >
          {questions.map((q) => (
            <li key={q.id}>
              {selected !== null && q.id === selected.id
                ? article(selected, true)
                : article(q, false)}
            </li>
          ))}
        </ul>
      ) : selected === null ? (
        <p className="td-more !mt-0">None yet.</p>
      ) : null}
      <PageLinks
        label="Question pages"
        first={data.questionsAfter ? href(base, selection, 'questions-title') : null}
        next={
          data.questionsNext !== null
            ? href(base, { ...selection, questionsAfter: data.questionsNext }, 'questions-title')
            : null
        }
      />
      {ask ? (
        <AskQuestionForm
          action={actions.ask!}
          read={actions.askRead!}
          slug={data.slug}
          taskId={data.taskId}
          taskRevision={ask.taskRevision}
          nonce={ask.nonce}
          expectedUsername={ask.expectedUsername}
          channels={ask.channels}
        />
      ) : null}
    </Group>
  );
}
