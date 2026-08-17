import type { MultiplayerApp, Project, User } from '@multiplayer/server';
import { currentActor } from './actor';
import { getApp } from './app-instance';
import { loadOrNotFound } from './not-found';
import { listOrganizationMembers } from './scoped';

export async function loadOrgWorkspace(orgSlug: string): Promise<{
  app: MultiplayerApp;
  user: User | null;
  org: { id: string; slug: string; name: string; billingAccountId: string };
  projects: Project[];
  members: Array<{ userId: string; role: string; displayName: string }>;
}> {
  const user = await currentActor();
  const app = await getApp();
  return loadOrNotFound(() => {
    const org = app.getOrganization(orgSlug, user?.id ?? null);
    const projects = app.listOrganizationProjects(org.id, user?.id ?? null);
    const { members } = listOrganizationMembers(app, orgSlug, user?.id ?? null);
    return { app, user, org, projects, members };
  });
}
