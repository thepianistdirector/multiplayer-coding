import type { AppContract, Project } from '@multiplayer/server';

/** Whether the project tabs offer Settings. Every settings page still checks on the server. */
export async function canManageProject(
  app: Pick<AppContract, 'capabilitiesFor'>,
  viewerId: string | null,
  project: Project,
): Promise<boolean> {
  return viewerId ? (await app.capabilitiesFor(viewerId, project)).has('project.configure') : false;
}
