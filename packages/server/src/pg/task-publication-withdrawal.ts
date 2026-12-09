import { DomainError } from '@multiplayer/domain';
import type { TaskPublication, WithdrawTaskPublicationInput } from '../task-publication-types.js';
import { parseWithdrawTaskPublicationInput } from '../task-publication-withdrawal.js';
import { loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import { withActor, type PgContext } from './client.js';
import { mapPublication } from './task-publications.js';

export async function withdrawTaskPublication(
  ctx: PgContext,
  actorId: string,
  slug: string,
  supplied: WithdrawTaskPublicationInput,
): Promise<TaskPublication> {
  const input = parseWithdrawTaskPublicationInput(supplied);
  return withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    await requireCapPg(tx, actorId, project.id, 'task.create');
    try {
      const result = await tx.query(
        'SELECT * FROM public.withdraw_task_publication_guarded($1, $2, $3)',
        [project.id, input.publicationId, input.reason],
      );
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Task publication not found');
      return mapPublication(result.rows[0] as Record<string, unknown>);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing task.create capability');
      if (code === 'P0002') throw new DomainError('NOT_FOUND', 'Task publication not found');
      if (code === '23505') throw new DomainError('CONFLICT', (error as Error).message);
      if (code === '22023') throw new DomainError('INVALID_STATE', (error as Error).message);
      if (code === '22001') throw new DomainError('INVALID_INPUT', (error as Error).message);
      throw error;
    }
  });
}
