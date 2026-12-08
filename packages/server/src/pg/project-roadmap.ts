import { DomainError } from '@multiplayer/domain';
import {
  parseUpdateProjectRoadmapInput,
  storedProjectRoadmap,
  type ProjectRoadmapView,
  type UpdateProjectRoadmapInput,
} from '../project-roadmap.js';
import { loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import { withActor, type PgContext } from './client.js';
import { now } from '../ids.js';

export async function getProjectRoadmap(ctx: PgContext, slug: string, viewerId: string | null): Promise<ProjectRoadmapView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const result = await tx.query('SELECT roadmap, updated_at FROM project_roadmaps WHERE project_id = $1', [project.id]);
    const row = result.rows[0] as { roadmap: unknown; updated_at: unknown } | undefined;
    if (!row) return { roadmap: null, updatedAt: null };
    // A stored value the parser refuses reads as no roadmap but keeps its token, so it can be replaced.
    return { roadmap: storedProjectRoadmap(row.roadmap), updatedAt: Number(row.updated_at) };
  });
}

export async function updateProjectRoadmap(
  ctx: PgContext,
  actorId: string,
  slug: string,
  input: UpdateProjectRoadmapInput,
): Promise<ProjectRoadmapView> {
  const { expectedUpdatedAt, roadmap } = parseUpdateProjectRoadmapInput(input);
  return withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    // Content visibility first, as the file fixture: a pending invitee sees the row, not the roadmap.
    const readable = await tx.query<{ ok: boolean }>('SELECT public.can_read_project_content($1) AS ok', [project.id]);
    if (readable.rows[0]?.ok !== true) throw new DomainError('NOT_FOUND', 'Project not found');
    await requireCapPg(tx, actorId, project.id, 'project.configure');
    try {
      const result = await tx.query(
        'SELECT updated_at FROM public.save_project_roadmap_guarded($1, $2, $3::jsonb, $4)',
        [project.id, expectedUpdatedAt, roadmap === null ? null : JSON.stringify(roadmap), now()],
      );
      const row = result.rows[0] as { updated_at: unknown } | undefined;
      if (!row) throw new DomainError('NOT_FOUND', 'Project not found');
      return roadmap === null ? { roadmap: null, updatedAt: null } : { roadmap, updatedAt: Number(row.updated_at) };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
      if (code === 'P0002') throw new DomainError('CONFLICT', 'The roadmap changed. Read it again before saving.');
      if (code === '22023') throw new DomainError('INVALID_INPUT', 'Invalid roadmap');
      throw error;
    }
  });
}
