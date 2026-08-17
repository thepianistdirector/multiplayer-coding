import type { ProjectStatus, ProjectVisibility } from './types.js';

/** Mirrors supabase/migrations/0001_init.sql projects_select. */
export function rlsProjectSelect(input: {
  visibility: ProjectVisibility;
  status: ProjectStatus;
  isOwner: boolean;
  isMember: boolean;
}): boolean {
  return (input.visibility === 'PUBLIC' && input.status !== 'DRAFT') || input.isOwner || input.isMember;
}
