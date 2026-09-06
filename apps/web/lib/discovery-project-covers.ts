import { DomainError } from '@multiplayer/domain';
import type { AppContract, Project } from '@multiplayer/server';
import type { ProjectMedia } from './project-media-form';

/** Public discovery never borrows the signed-in viewer's private media access. */
export async function loadPublicProjectCovers(
  app: Pick<AppContract, 'listProjectMedia'>,
  projects: Pick<Project, 'id' | 'slug' | 'visibility'>[],
): Promise<Record<string, ProjectMedia | null>> {
  const publicProjects = projects.filter((project) => project.visibility === 'PUBLIC');
  const covers: Record<string, ProjectMedia | null> = {};
  let next = 0;
  // Keep discovery's per-project reads bounded even when many projects match.
  await Promise.all(Array.from({ length: Math.min(4, publicProjects.length) }, async () => {
    while (next < publicProjects.length) {
      const project = publicProjects[next++];
      if (!project) continue;
      try {
        const images = await app.listProjectMedia(project.slug, null);
        const first = images[0];
        covers[project.id] = first?.projectId === project.id && first.position === 0
          ? first
          : null;
      } catch (error) {
        // Visibility can change between discovery and the scoped gallery read.
        if (!(error instanceof DomainError) || error.code !== 'NOT_FOUND') throw error;
        covers[project.id] = null;
      }
    }
  }));
  return covers;
}
