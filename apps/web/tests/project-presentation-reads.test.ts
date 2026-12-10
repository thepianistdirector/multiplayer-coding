import { describe, expect, it, vi } from 'vitest';
import {
  loadProjectPresentationReads,
  type ProjectPresentationApp,
  type ReadGuard,
} from '../lib/project-presentation-reads';

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
/** Drains queued microtasks and continuations without any wall-clock assumption. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

const SLUG = 'public-project';
const PROJECT = { id: 'project-1', slug: SLUG, visibility: 'PUBLIC' };
const VIEWER = 'reader';

const WORKSPACE = { channels: [{ id: 'channel' }], members: [{ userId: VIEWER, role: 'MEMBER' }] };
const CONTENT = { storySections: [{ title: 'Story' }], links: [{ href: 'https://example.test' }] };
const REPOSITORY = { htmlUrl: 'https://github.test/x', fullName: 'x/y', licenseSpdx: 'MIT' };
const IMAGES = [{ id: 'image' }];
const PROGRESS = { project: PROJECT, progress: { total: 10, done: 3, active: 2, blocked: 1, cancelled: 4 }, waves: { total: 2, done: 0 }, originalBaseline: null };

class NotFoundSignal extends Error {}
const passThroughGuard: ReadGuard = (fn) => fn();

function fixture(guard: ReadGuard = passThroughGuard) {
  const workspace = deferred<unknown>();
  const content = deferred<unknown>();
  const repository = deferred<unknown>();
  const images = deferred<unknown>();
  const progress = deferred<unknown>();
  const app = {
    loadProjectWorkspace: vi.fn(() => workspace.promise),
    getProjectCampaignContent: vi.fn(() => content.promise),
    getProjectRepositoryConnection: vi.fn(() => repository.promise),
    listProjectMedia: vi.fn(() => images.promise),
    getProjectProgress: vi.fn(() => progress.promise),
  };
  const run = (viewerId: string | null = VIEWER) =>
    loadProjectPresentationReads({
      app: app as unknown as ProjectPresentationApp,
      projectSlug: SLUG,
      viewerId,
      guard,
    });
  const answerAll = () => {
    workspace.resolve(WORKSPACE);
    content.resolve(CONTENT);
    repository.resolve(REPOSITORY);
    images.resolve(IMAGES);
    progress.resolve(PROGRESS);
  };
  return { app, workspace, content, repository, images, progress, run, answerAll };
}

describe('project presentation reads', () => {
  it('starts the five independent reads together, before any of them answers', async () => {
    const f = fixture();
    const result = f.run();
    await settle();
    for (const read of Object.values(f.app)) expect(read).toHaveBeenCalledTimes(1);
    f.answerAll();
    await result;
  });

  it('passes the same project slug and viewer to every scoped read', async () => {
    const f = fixture();
    const result = f.run();
    f.answerAll();
    await result;
    for (const read of Object.values(f.app)) expect(read).toHaveBeenCalledWith(SLUG, VIEWER);
  });

  it('maps fields correctly when reads answer in reverse order', async () => {
    const f = fixture();
    const result = f.run();
    f.progress.resolve(PROGRESS);
    f.images.resolve(IMAGES);
    f.repository.resolve(REPOSITORY);
    f.content.resolve(CONTENT);
    await settle();
    f.workspace.resolve(WORKSPACE);
    expect(await result).toEqual({
      members: WORKSPACE.members,
      storySections: CONTENT.storySections,
      links: CONTENT.links,
      repository: REPOSITORY,
      images: IMAGES,
      projectProgress: PROGRESS,
    });
  });

  describe('errors', () => {
    it('applies the injected guard to every scoped read', async () => {
      const guarded: string[] = [];
      const guard: ReadGuard = (fn) => {
        guarded.push('guard');
        return fn();
      };
      const f = fixture(guard);
      const result = f.run();
      f.answerAll();
      await result;
      expect(guarded).toHaveLength(5);
    });

    it('propagates what the guard throws for a failed independent read', async () => {
      const guard: ReadGuard = (fn) =>
        fn().catch(() => {
          throw new NotFoundSignal('collapsed');
        });
      const f = fixture(guard);
      const result = f.run();
      f.repository.reject(new Error('PRIVATE_PROJECT'));
      await expect(result).rejects.toBeInstanceOf(NotFoundSignal);
      f.answerAll();
    });
  });
});
