import type { Project } from '../models.js';
import { withActor, type PgContext } from './client.js';
import { searchProjects } from './identity.js';

/** Reuse the existing project search visibility read, then select the actor's saved public follows. */
export async function listFollowedPublicProjects(ctx: PgContext, userId: string): Promise<Project[]> {
  const visible = await searchProjects(ctx, userId);
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query<{ project_id: string }>(
      'SELECT project_id FROM follows WHERE user_id = $1',
      [userId],
    );
    const followedIds = new Set(result.rows.map((follow) => follow.project_id));
    return visible.filter((project) => project.visibility === 'PUBLIC' && followedIds.has(project.id));
  });
}
