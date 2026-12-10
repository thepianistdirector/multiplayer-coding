import type { AppContract, Project } from '@multiplayer/server';

/** Whether the project tabs offer Settings: to maintainers and up, who can change something there. Every settings page still checks on the server. */
export async function canManageProject(
  app: Pick<AppContract, 'capabilitiesFor'>,
  viewerId: string | null,
  project: Project,
): Promise<boolean> {
  return viewerId ? (await app.capabilitiesFor(viewerId, project)).has('repo.connect') : false;
}
