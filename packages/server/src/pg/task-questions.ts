import { DomainError } from '@multiplayer/domain';
import { createId } from '../ids.js';
import { withActor, type PgContext, type PoolClient } from './client.js';
import { loadVisibleProjectBySlug } from './authz.js';
import { getScopedTask } from './governance.js';
import {
  parseCreateTaskQuestion,
  parseRecordTaskQuestionDecision,
  questionPageQuery,
  questionCursor,
  questionInvalid,
  questionView,
  type TaskQuestion,
  type TaskQuestionDecisionView,
  type TaskQuestionView,
  type CreateTaskQuestionInput,
  type RecordTaskQuestionDecisionInput,
  type QuestionPageQuery,
  type QuestionPage,
} from '../task-questions.js';
function mapped(row: Record<string, unknown>): TaskQuestion {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    taskRevisionId: String(row.task_revision_id),
    createdBy: String(row.created_by),
    createdAt: Number(row.created_at),
    input: parseCreateTaskQuestion(row.input),
  };
}
function decision(row: Record<string, unknown>): TaskQuestionDecisionView {
  return {
    id: String(row.id),
    sequence: Number(row.sequence),
    recordedBy: String(row.recorded_by),
    recordedAt: Number(row.recorded_at),
    disposition: row.disposition as TaskQuestionDecisionView['disposition'],
    answer: String(row.answer),
    citation: (row.citation ?? null) as TaskQuestionDecisionView['citation'],
  };
}
const DECISION_COLUMNS =
  'd.id,d.sequence,d.recorded_by,d.recorded_at,d.disposition,d.answer,task_question_citation(d.id) AS citation';
async function load(tx: PoolClient, slug: string, id: string, actor: string | null) {
  const project = await loadVisibleProjectBySlug(tx, slug, actor);
  const rows = await tx.query(
    'SELECT q.*,t.revision AS current_revision,t.revision_id AS current_revision_id FROM task_questions q JOIN tasks t ON t.id=q.task_id WHERE q.id=$1 AND q.project_id=$2',
    [id, project.id],
  );
  if (!rows.rows[0]) throw new DomainError('NOT_FOUND', 'Question not found');
  return rows.rows[0];
}
async function view(tx: PoolClient, row: Record<string, unknown>): Promise<TaskQuestionView> {
  const latest = await tx.query(
    `SELECT ${DECISION_COLUMNS} FROM task_question_decisions d WHERE d.question_id=$1 ORDER BY d.sequence DESC LIMIT 1`,
    [row.id],
  );
  return questionView(
    mapped(row),
    Number(row.current_revision),
    latest.rows[0] ? decision(latest.rows[0]) : null,
    String(row.current_revision_id),
  );
}
function translated(error: unknown): never {
  const code = (error as { code?: string })?.code;
  if (code === 'P0002') throw new DomainError('NOT_FOUND', 'Question not found');
  if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing capability');
  if (code === '22023') throw new DomainError('INVALID_INPUT', 'Invalid question input');
  if (code === 'P0001') throw new DomainError('INVALID_STATE', 'Cite a decided poll');
  throw error;
}
export async function getTaskQuestion(
  ctx: PgContext,
  slug: string,
  id: string,
  actor: string | null,
) {
  return withActor(ctx.pool, actor, async (tx) => view(tx, await load(tx, slug, id, actor)));
}
export async function createTaskQuestion(
  ctx: PgContext,
  actor: string,
  slug: string,
  value: CreateTaskQuestionInput,
) {
  const input = parseCreateTaskQuestion(value);
  try {
    return await withActor(ctx.pool, actor, async (tx) => {
      await loadVisibleProjectBySlug(tx, slug, actor);
      const result = await tx.query('SELECT * FROM create_task_question_guarded($1,$2,$3::jsonb)', [
        slug,
        createId('qst'),
        JSON.stringify(input),
      ]);
      return view(tx, await load(tx, slug, String(result.rows[0].id), actor));
    });
  } catch (error) {
    translated(error);
  }
}
export async function recordTaskQuestionDecision(
  ctx: PgContext,
  actor: string,
  slug: string,
  id: string,
  value: RecordTaskQuestionDecisionInput,
) {
  const input = parseRecordTaskQuestionDecision(value);
  try {
    return await withActor(ctx.pool, actor, async (tx) => {
      await load(tx, slug, id, actor);
      const result = await tx.query(
        'SELECT record_task_question_decision_guarded($1,$2,$3,$4::jsonb) AS id',
        [slug, id, createId('qdc'), JSON.stringify(input)],
      );
      const recorded = await tx.query(
        `SELECT ${DECISION_COLUMNS} FROM task_question_decisions d WHERE d.id=$1`,
        [result.rows[0].id],
      );
      return {
        recorded: decision(recorded.rows[0]),
        question: await view(tx, await load(tx, slug, id, actor)),
      };
    });
  } catch (error) {
    translated(error);
  }
}
export async function listTaskQuestions(
  ctx: PgContext,
  slug: string,
  taskId: string,
  actor: string | null,
  query: QuestionPageQuery = {},
): Promise<QuestionPage<TaskQuestionView>> {
  await getScopedTask(ctx, slug, taskId, actor);
  const key = `questions/${slug}/${taskId}`;
  const { limit, anchor } = questionPageQuery(key, query);
  return withActor(ctx.pool, actor, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actor);
    if (anchor) {
      const found = await tx.query(
        'SELECT id FROM task_questions WHERE project_id=$1 AND task_id=$2 AND id=$3 AND created_at=$4',
        [project.id, taskId, anchor.id, anchor.time],
      );
      if (!found.rowCount) questionInvalid('Invalid question cursor');
    }
    const result = await tx.query(
      `SELECT q.*,t.revision AS current_revision,t.revision_id AS current_revision_id,(SELECT to_jsonb(latest) FROM (SELECT ${DECISION_COLUMNS} FROM task_question_decisions d WHERE d.question_id=q.id ORDER BY d.sequence DESC LIMIT 1) latest) AS latest_decision FROM task_questions q JOIN tasks t ON t.id=q.task_id WHERE q.project_id=$1 AND q.task_id=$2 AND ($3::bigint IS NULL OR q.created_at>$3 OR(q.created_at=$3 AND q.id COLLATE "C">$4::text COLLATE "C")) ORDER BY q.created_at,q.id COLLATE "C" LIMIT $5`,
      [project.id, taskId, anchor?.time ?? null, anchor?.id ?? null, limit + 1],
    );
    const rows = result.rows.slice(0, limit);
    const last = rows.at(-1);
    return {
      items: rows.map((row) =>
        questionView(
          mapped(row),
          Number(row.current_revision),
          row.latest_decision ? decision(row.latest_decision) : null,
          String(row.current_revision_id),
        ),
      ),
      hasMore: result.rows.length > limit,
      nextCursor: last
        ? questionCursor(key, limit, Number(last.created_at), String(last.id))
        : null,
    };
  });
}
export async function listTaskQuestionDecisions(
  ctx: PgContext,
  slug: string,
  id: string,
  actor: string | null,
  query: QuestionPageQuery = {},
): Promise<QuestionPage<TaskQuestionDecisionView>> {
  const key = `decisions/${slug}/${id}`;
  const { limit, anchor } = questionPageQuery(key, query);
  return withActor(ctx.pool, actor, async (tx) => {
    await load(tx, slug, id, actor);
    if (anchor) {
      const found = await tx.query(
        'SELECT id FROM task_question_decisions WHERE question_id=$1 AND id=$2 AND sequence=$3',
        [id, anchor.id, anchor.time],
      );
      if (!found.rowCount) questionInvalid('Invalid question cursor');
    }
    const result = await tx.query(
      `SELECT ${DECISION_COLUMNS} FROM task_question_decisions d WHERE d.question_id=$1 AND ($2::integer IS NULL OR d.sequence>$2) ORDER BY d.sequence LIMIT $3`,
      [id, anchor?.time ?? null, limit + 1],
    );
    const rows = result.rows.slice(0, limit);
    const last = rows.at(-1);
    return {
      items: rows.map(decision),
      hasMore: result.rows.length > limit,
      nextCursor: last ? questionCursor(key, limit, Number(last.sequence), String(last.id)) : null,
    };
  });
}
