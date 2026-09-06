import type { AppContract, Project } from '@multiplayer/server';

export const FOLLOWED_PUBLICATION_PROJECT_LIMIT = 5;
export const FOLLOWED_PUBLICATIONS_PER_PROJECT = 3;
export const FOLLOWED_PUBLICATION_ITEM_LIMIT = 6;

export interface FollowedPublicationItem {
  id: string;
  projectName: string;
  title: string;
  href: string;
  publishedAt: number;
  taskCount: number;
}
export interface FollowedPublicationPreview {
  items: FollowedPublicationItem[];
  checkedProjects: number;
  totalProjects: number;
  failedProjects: number;
}

/** Only the caller's saved public follows; at most five bounded reads, without polling or further pages. */
export async function loadFollowedProjectPublications(
  app: Pick<AppContract, 'listPublishedTaskPlans'>,
  projects: readonly Pick<Project, 'id' | 'slug' | 'name' | 'visibility'>[],
  viewerId: string,
): Promise<FollowedPublicationPreview> {
  const followed = [...new Map(projects.filter(project => project.visibility === 'PUBLIC').map(project => [project.id, project])).values()];
  const checked = followed.slice(0, FOLLOWED_PUBLICATION_PROJECT_LIMIT);
  let failedProjects = 0;
  const pages = await Promise.all(checked.map(async project => {
    try {
      const page = await app.listPublishedTaskPlans(project.slug, viewerId, { limit: FOLLOWED_PUBLICATIONS_PER_PROJECT });
      return page.plans.slice(0, FOLLOWED_PUBLICATIONS_PER_PROJECT).flatMap(plan => {
        if (plan.projectId !== project.id || plan.status !== 'PUBLISHED' || plan.publishedAt === null || !Number.isSafeInteger(plan.publishedAt) || plan.publishedAt < 0 || Number.isNaN(new Date(plan.publishedAt).getTime())) return [];
        return [{ id: plan.id, projectName: project.name, title: plan.request.snapshot.approval.title,
          href: `/p/${project.slug}/proposals/${plan.proposalId}`, publishedAt: plan.publishedAt,
          taskCount: plan.request.snapshot.tasks.length }];
      });
    } catch {
      failedProjects += 1;
      return [];
    }
  }));
  const items = pages.flat().sort((a, b) => b.publishedAt - a.publishedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)).slice(0, FOLLOWED_PUBLICATION_ITEM_LIMIT);
  return { items, checkedProjects: checked.length, totalProjects: followed.length, failedProjects };
}
