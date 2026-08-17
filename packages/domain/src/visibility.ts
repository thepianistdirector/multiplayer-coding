import { DomainError } from './errors.js';
import type { ProjectStatus, ProjectVisibility } from './types.js';

export interface ProjectAccessInput {
  visibility: ProjectVisibility;
  status: ProjectStatus;
  ownerUserId: string;
  organizationId: string | null;
  memberUserIds: ReadonlySet<string>;
  inviteeUserIds?: ReadonlySet<string>;
}

export interface Viewer {
  userId: string | null;
  isPlatformAdmin?: boolean;
}

export function isDiscoverablePublicly(project: Pick<ProjectAccessInput, 'visibility' | 'status'>): boolean {
  return project.visibility === 'PUBLIC' && project.status !== 'DRAFT';
}

export function canViewProject(project: ProjectAccessInput, viewer: Viewer): boolean {
  if (viewer.isPlatformAdmin) return true;
  if (project.visibility === 'PUBLIC' && project.status !== 'DRAFT') return true;
  if (!viewer.userId) return false;
  if (project.ownerUserId === viewer.userId) return true;
  if (project.memberUserIds.has(viewer.userId)) return true;
  if (project.inviteeUserIds?.has(viewer.userId)) return true;
  return false;
}

export function canEnumerateInSearch(project: ProjectAccessInput, viewer: Viewer): boolean {
  if (project.visibility === 'PRIVATE') {
    return canViewProject(project, viewer) && Boolean(viewer.userId);
  }
  if (project.visibility === 'UNLISTED') {
    return canViewProject(project, viewer) && Boolean(viewer.userId);
  }
  return isDiscoverablePublicly(project);
}

export function assertCanViewProject(project: ProjectAccessInput, viewer: Viewer): void {
  if (!canViewProject(project, viewer)) {
    throw new DomainError(
      project.visibility === 'PRIVATE' ? 'PRIVATE_PROJECT' : 'NOT_FOUND',
      'Project not found',
    );
  }
}

export function publicSafeProjectProjection<T extends { visibility: ProjectVisibility }>(
  project: T,
  viewer: Viewer,
  access: ProjectAccessInput,
): T | null {
  if (!canViewProject(access, viewer)) return null;
  return project;
}
