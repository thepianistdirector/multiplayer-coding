/**
 * Read scheduling for the public project page, after the overview gate.
 *
 * The route still awaits the authoritative overview first; nothing here runs before
 * that resolves. Given the overview result, the five independent scoped reads
 * (workspace, content, repository, media, progress) start together under the same
 * viewer and the same guard.
 *
 * Pure with respect to Next: the guard (loadOrNotFound in the route) is injected so
 * the scheduling can be exercised with deferred promises in a focused test.
 */
import type { AppContract } from '@multiplayer/server';

export type ReadGuard = <T>(fn: () => Promise<T>) => Promise<T>;

export type ProjectPresentationApp = Pick<
  AppContract,
  | 'loadProjectWorkspace'
  | 'getProjectCampaignContent'
  | 'getProjectRepositoryConnection'
  | 'listProjectMedia'
  | 'getProjectProgress'
>;

export type ProjectPresentationReadsInput = {
  app: ProjectPresentationApp;
  /** The route param, exactly as the route already passed it to each scoped read. */
  projectSlug: string;
  viewerId: string | null;
  guard: ReadGuard;
};

export type ProjectPresentationReads = {
  members: Awaited<ReturnType<AppContract['loadProjectWorkspace']>>['members'];
  storySections: Awaited<ReturnType<AppContract['getProjectCampaignContent']>>['storySections'];
  links: Awaited<ReturnType<AppContract['getProjectCampaignContent']>>['links'];
  repository: Awaited<ReturnType<AppContract['getProjectRepositoryConnection']>>;
  images: Awaited<ReturnType<AppContract['listProjectMedia']>>;
  projectProgress: Awaited<ReturnType<AppContract['getProjectProgress']>>;
};

/** A guard that throws synchronously must not orphan reads already started. */
function start<T>(guard: ReadGuard, fn: () => Promise<T>): Promise<T> {
  try {
    return guard(fn);
  } catch (error) {
    return Promise.reject(error);
  }
}

export async function loadProjectPresentationReads({
  app,
  projectSlug,
  viewerId,
  guard,
}: ProjectPresentationReadsInput): Promise<ProjectPresentationReads> {
  const workspace = start(guard, () => app.loadProjectWorkspace(projectSlug, viewerId));
  const content = start(guard, () => app.getProjectCampaignContent(projectSlug, viewerId));
  const repository = start(guard, () => app.getProjectRepositoryConnection(projectSlug, viewerId));
  const images = start(guard, () => app.listProjectMedia(projectSlug, viewerId));
  const projectProgress = start(guard, () => app.getProjectProgress(projectSlug, viewerId));
  const [{ members }, { storySections, links }, repositoryValue, imagesValue, progressValue] = await Promise.all([
    workspace,
    content,
    repository,
    images,
    projectProgress,
  ]);
  return { members, storySections, links, repository: repositoryValue, images: imagesValue, projectProgress: progressValue };
}
