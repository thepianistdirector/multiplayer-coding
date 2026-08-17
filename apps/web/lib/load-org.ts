import type { AppContract, Project, User } from '@multiplayer/server';
import { currentActor } from './actor';
import { getApp } from './app-instance';
import { loadOrNotFound } from './not-found';
import { listOrganizationMembers } from './scoped';

export async function loadOrgWorkspace(orgSlug: string): Promise<{
  app: AppContract;
  user: User | null;
  org: { id: string; slug: string; name: string; billingAccountId: string };
  projects: Project[];
  members: Array<{ userId: string; role: string; displayName: string }>;
}> {
  const user = await currentActor();
  const app = await getApp();
  return loadOrNotFound(async () => {
    const org = await app.getOrganization(orgSlug, user?.id ?? null);
    const projects = await app.listOrganizationProjects(org.id, user?.id ?? null);
    const { members } = await listOrganizationMembers(app, orgSlug, user?.id ?? null);
    return { app, user, org, projects, members };
  });
}
