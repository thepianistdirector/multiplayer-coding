import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Project } from './models.js';
import { identityEditorRole, parseUpdateProjectIdentityInput, type UpdateProjectIdentityInput } from './project-identity.js';
import { parseUpdateProjectCategoryInput, type UpdateProjectCategoryInput } from './project-category.js';

function editorRole(app: MultiplayerApp, actorId: string, project: Project): boolean {
  const member = app.db.projectMembers.find((row) => row.projectId === project.id && row.userId === actorId);
  const org = project.organizationId
    ? app.db.organizationMembers.find((row) => row.organizationId === project.organizationId && row.userId === actorId)
    : undefined;
  return identityEditorRole(member?.role, org?.role);
}

/** File-store twin of update_project_identity_guarded (0073): visibility, role, parse, then compare-and-set. */
export async function updateProjectIdentity(app: MultiplayerApp, actorId: string, slug: string, input: UpdateProjectIdentityInput): Promise<Project> {
  const { expected, content } = parseUpdateProjectIdentityInput(input);
  const project = await app.getProjectBySlug(slug, actorId);
  // Everything after the last await runs synchronously, so no other write interleaves.
  const current = app.db.projects.find((row) => row.id === project.id);
  if (!current || current.slug !== slug) throw new DomainError('NOT_FOUND', 'Project not found');
  if (!editorRole(app, actorId, current)) throw new DomainError('FORBIDDEN', 'Only a project owner or admin can edit its name and tagline');
  if (current.name !== expected.name || current.tagline !== expected.tagline)
    throw new DomainError('CONFLICT', 'Project details changed. Reload them before saving.');
  current.name = content.name;
  current.tagline = content.tagline;
  return { ...current };
}

export async function canEditProjectIdentity(app: MultiplayerApp, actorId: string, slug: string): Promise<boolean> {
  const project = await app.getProjectBySlug(slug, actorId);
  return editorRole(app, actorId, project);
}

/** File-store twin of update_project_category_guarded (0074): the same order, with the no-op after the CAS. */
export async function updateProjectCategory(app: MultiplayerApp, actorId: string, slug: string, input: UpdateProjectCategoryInput): Promise<Project> {
  const { expected, content } = parseUpdateProjectCategoryInput(input);
  const project = await app.getProjectBySlug(slug, actorId);
  const current = app.db.projects.find((row) => row.id === project.id);
  if (!current || current.slug !== slug) throw new DomainError('NOT_FOUND', 'Project not found');
  if (!editorRole(app, actorId, current)) throw new DomainError('FORBIDDEN', 'Only a project owner or admin can edit its category');
  if (current.category !== expected) throw new DomainError('CONFLICT', 'The category changed. Reload it before saving.');
  current.category = content;
  return { ...current };
}
