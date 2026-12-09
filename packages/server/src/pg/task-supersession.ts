import { DomainError } from '@multiplayer/domain';
import type { Task } from '../models.js';
import { now } from '../ids.js';
import { parseCloseQuestInput, parseSupersedeLegacyTaskInput, type CloseQuestInput, type SupersedeLegacyTaskInput } from '../task-supersession.js';
import { loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import { mapTask } from './governance.js';
import { withActor, type PgContext } from './client.js';

export async function supersedeLegacyTask(ctx: PgContext, actorId: string, slug: string, supplied: SupersedeLegacyTaskInput): Promise<Task> {
  const input = parseSupersedeLegacyTaskInput(supplied);
  return withActor(ctx.pool, actorId, async tx => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    await requireCapPg(tx, actorId, project.id, 'task.create');
    if (project.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE', 'Planning supersession requires a public project');
    try {
      const result = await tx.query('SELECT * FROM public.supersede_legacy_task_guarded($1, $2, $3::jsonb, $4, $5, $6)', [project.id, input.taskId, JSON.stringify(input.expected), input.replacementPublicationId, input.reason, now()]);
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Task not found');
      return mapTask(result.rows[0] as Record<string, unknown>);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing task.create capability');
      if (code === 'P0002') throw new DomainError('CONFLICT', 'Task changed or already has a different supersession record. Reload its saved revision and model instructions.');
      if (code === '22023') throw new DomainError('INVALID_STATE', (error as Error).message);
      if (code === '22001') throw new DomainError('INVALID_INPUT', 'Invalid supersession input');
      throw error;
    }
  });
}

export async function closeQuest(ctx: PgContext, actorId: string, slug: string, supplied: CloseQuestInput): Promise<Task> {
  const input = parseCloseQuestInput(supplied);
  return withActor(ctx.pool, actorId, async tx => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    await requireCapPg(tx, actorId, project.id, 'task.create');
    try {
      const result = await tx.query('SELECT * FROM public.close_open_quest_guarded($1, $2, $3::jsonb, $4, $5)', [project.id, input.taskId, JSON.stringify(input.expected), input.reason, now()]);
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Task not found');
      return mapTask(result.rows[0] as Record<string, unknown>);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing task.create capability');
      if (code === 'P0002') throw new DomainError('CONFLICT', 'Task changed or already has a different closure or supersession record. Reload its saved revision and model instructions.');
      if (code === '22023') throw new DomainError('INVALID_STATE', (error as Error).message);
      if (code === '22001') throw new DomainError('INVALID_INPUT', 'Invalid closure input');
      throw error;
    }
  });
}
