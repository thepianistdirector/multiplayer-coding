import { DomainError } from '@multiplayer/domain';
import type { Project } from '../models.js';
import { identityEditorRole, parseUpdateProjectIdentityInput, type UpdateProjectIdentityInput } from '../project-identity.js';
import { parseUpdateProjectCategoryInput, type UpdateProjectCategoryInput } from '../project-category.js';
import { findOrgMemberRole, findProjectMember, loadVisibleProjectBySlug, mapProject } from './authz.js';
import { withActor, type PgContext } from './client.js';

/** Save a project's name and tagline through update_project_identity_guarded (0073). */
export async function updateProjectIdentity(ctx: PgContext, actorId: string, slug: string, input: UpdateProjectIdentityInput): Promise<Project> {
  const { expected, content } = parseUpdateProjectIdentityInput(input);
  const row = await withActor(ctx.pool, actorId, async (tx) => {
    // The function repeats this visibility check under its own lock.
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    try {
      const result = await tx.query('SELECT * FROM public.update_project_identity_guarded($1, $2::jsonb, $3::jsonb)', [project.id, JSON.stringify(expected), JSON.stringify(content)]);
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Project not found');
      return result.rows[0] as Record<string, unknown>;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Only a project owner or admin can edit its name and tagline');
      if (code === 'P0002') throw new DomainError('CONFLICT', 'Project details changed. Reload them before saving.');
      if (code === '22023' || code === '22001' || code === '22021' || code === '22P05') throw new DomainError('INVALID_INPUT', 'Invalid project name or tagline');
      throw error;
    }
  });
  return mapProject(row);
}

/** Whether the actor holds a role that may edit the name and tagline of a project it can see. */
export async function canEditProjectIdentity(ctx: PgContext, actorId: string, slug: string): Promise<boolean> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    const member = await findProjectMember(tx, project.id, actorId);
    const orgRole = project.organizationId ? await findOrgMemberRole(tx, project.organizationId, actorId) : null;
    return identityEditorRole(member?.role, orgRole);
  });
}

/** Save a project's category through update_project_category_guarded (0074). */
export async function updateProjectCategory(ctx: PgContext, actorId: string, slug: string, input: UpdateProjectCategoryInput): Promise<Project> {
  const { expected, content } = parseUpdateProjectCategoryInput(input);
  const row = await withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, actorId);
    try {
      const result = await tx.query('SELECT * FROM public.update_project_category_guarded($1, $2, $3)', [project.id, expected, content]);
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Project not found');
      return result.rows[0] as Record<string, unknown>;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Only a project owner or admin can edit its category');
      if (code === 'P0002') throw new DomainError('CONFLICT', 'The category changed. Reload it before saving.');
      if (code === '22023' || code === '22001' || code === '22021' || code === '22P05') throw new DomainError('INVALID_INPUT', 'Invalid project category');
      throw error;
    }
  });
  return mapProject(row);
}
