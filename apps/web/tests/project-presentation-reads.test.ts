import { describe, expect, it, vi } from 'vitest';
import type { ProposalSummary, ScopedProposalView } from '@multiplayer/server';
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
const PRIVATE = { ...PROJECT, visibility: 'PRIVATE' };
const VIEWER = 'reader';

const WORKSPACE = { channels: [{ id: 'channel' }], members: [{ userId: VIEWER, role: 'MEMBER' }] };
const CONTENT = { storySections: [{ title: 'Story' }], links: [{ href: 'https://example.test' }] };
const REPOSITORY = { htmlUrl: 'https://github.test/x', fullName: 'x/y', licenseSpdx: 'MIT' };
const IMAGES = [{ id: 'image' }];
const PROGRESS = { project: PROJECT, progress: { total: 10, done: 3, active: 2, blocked: 1, cancelled: 4 }, waves: { total: 2, done: 0 }, originalBaseline: null };

function summary(id: string, status = 'VOTING'): ProposalSummary {
  return { id, status } as unknown as ProposalSummary;
}
function detail(id: string, estimated: boolean): ScopedProposalView {
  return {
    id,
    options: [{ estimatedTokens: estimated ? 100 : null, estimatedDeveloperMinutes: null }],
  } as unknown as ScopedProposalView;
}
function proposalsAnswer(proposals: ProposalSummary[]) {
  return { proposals } as unknown as Awaited<ReturnType<ProjectPresentationApp['listProjectProposals']>>;
}

class NotFoundSignal extends Error {}
const passThroughGuard: ReadGuard = (fn) => fn();

function fixture(guard: ReadGuard = passThroughGuard) {
  const workspace = deferred<unknown>();
  const proposals = deferred<unknown>();
  const content = deferred<unknown>();
  const repository = deferred<unknown>();
  const images = deferred<unknown>();
  const progress = deferred<unknown>();
  const following = deferred<boolean>();
  const details = new Map<string, Deferred<ScopedProposalView>>();
  const detailOrder: string[] = [];
  const app = {
    listPublicProjectNeeds: vi.fn(async () => ({ items: [], nextCursor: null })),
    listProjectNeeds: vi.fn(async () => ({ items: [], nextCursor: null })),
    loadProjectWorkspace: vi.fn(() => workspace.promise),
    listProjectProposals: vi.fn(() => proposals.promise),
    getProjectCampaignContent: vi.fn(() => content.promise),
    getProjectRepositoryConnection: vi.fn(() => repository.promise),
    listProjectMedia: vi.fn(() => images.promise),
    getProjectProgress: vi.fn(() => progress.promise),
    getScopedProposalView: vi.fn((_slug: string, proposalId: string) => {
      const pending = deferred<ScopedProposalView>();
      details.set(proposalId, pending);
      detailOrder.push(proposalId);
      return pending.promise;
    }),
    isFollowingProject: vi.fn(() => following.promise),
  };
  const run = (project = PROJECT, viewerId: string | null = VIEWER) =>
    loadProjectPresentationReads({
      app: app as unknown as ProjectPresentationApp,
      projectSlug: SLUG,
      project,
      viewerId,
      guard,
    });
  const answerIndependent = () => {
    workspace.resolve(WORKSPACE);
    content.resolve(CONTENT);
    repository.resolve(REPOSITORY);
    images.resolve(IMAGES);
    progress.resolve(PROGRESS);
  };
  return { app, workspace, proposals, content, repository, images, progress, following, details, detailOrder, run, answerIndependent };
}

describe('project presentation reads', () => {
  it('starts the six independent reads together, before any of them answers', async () => {
    const f = fixture();
    const result = f.run();
    await settle();
    expect(f.app.loadProjectWorkspace).toHaveBeenCalledTimes(1);
    expect(f.app.listProjectProposals).toHaveBeenCalledTimes(1);
    expect(f.app.getProjectCampaignContent).toHaveBeenCalledTimes(1);
    expect(f.app.getProjectRepositoryConnection).toHaveBeenCalledTimes(1);
    expect(f.app.listProjectMedia).toHaveBeenCalledTimes(1);
    expect(f.app.getProjectProgress).toHaveBeenCalledTimes(1);
    expect(f.app.getScopedProposalView).not.toHaveBeenCalled();
    f.answerIndependent();
    f.proposals.resolve(proposalsAnswer([]));
    f.following.resolve(false);
    await result;
  });

  it('passes the same project slug and viewer to every scoped read', async () => {
    const f = fixture();
    const result = f.run();
    f.answerIndependent();
    f.proposals.resolve(proposalsAnswer([summary('p1')]));
    f.following.resolve(true);
    await settle();
    f.details.get('p1')!.resolve(detail('p1', true));
    await result;
    for (const read of [
      f.app.loadProjectWorkspace,
      f.app.listProjectProposals,
      f.app.getProjectCampaignContent,
      f.app.getProjectRepositoryConnection,
      f.app.listProjectMedia,
      f.app.getProjectProgress,
    ]) {
      expect(read).toHaveBeenCalledWith(SLUG, VIEWER);
    }
    expect(f.app.getScopedProposalView).toHaveBeenCalledWith(SLUG, 'p1', VIEWER);
    expect(f.app.isFollowingProject).toHaveBeenCalledWith(VIEWER, PROJECT.id);
  });

  it('begins the capacity scan when the proposal list answers, while other reads are still pending', async () => {
    const f = fixture();
    const result = f.run();
    f.proposals.resolve(proposalsAnswer([summary('p1')]));
    await settle();
    expect(f.app.getScopedProposalView).toHaveBeenCalledTimes(1);
    expect(f.app.loadProjectWorkspace).toHaveBeenCalledTimes(1);
    f.details.get('p1')!.resolve(detail('p1', true));
    f.answerIndependent();
    f.following.resolve(false);
    expect((await result).capacityProposal).toEqual(detail('p1', true));
  });

  it('maps fields correctly when reads answer in reverse order', async () => {
    const f = fixture();
    const result = f.run();
    f.following.resolve(true);
    f.progress.resolve(PROGRESS);
    f.images.resolve(IMAGES);
    f.repository.resolve(REPOSITORY);
    f.content.resolve(CONTENT);
    f.proposals.resolve(proposalsAnswer([summary('p1')]));
    await settle();
    f.details.get('p1')!.resolve(detail('p1', false));
    f.workspace.resolve(WORKSPACE);
    expect(await result).toEqual({
      channels: WORKSPACE.channels,
      members: WORKSPACE.members,
      proposals: [summary('p1')],
      storySections: CONTENT.storySections,
      links: CONTENT.links,
      repository: REPOSITORY,
      images: IMAGES,
      projectProgress: PROGRESS,
      needs: { items: [], nextCursor: null },
      capacityProposal: detail('p1', false),
      following: true,
    });
  });

  describe('capacity scan', () => {
    it('scans open proposals newest first, one at a time, and stops at the first planning estimate', async () => {
      const f = fixture();
      const result = f.run();
      f.answerIndependent();
      f.following.resolve(false);
      f.proposals.resolve(
        proposalsAnswer([summary('old', 'VOTING'), summary('closed', 'DELIVERED'), summary('mid', 'DISCUSSION'), summary('new', 'VOTING')]),
      );
      await settle();
      expect(f.detailOrder).toEqual(['new']);
      f.details.get('new')!.resolve(detail('new', false));
      await settle();
      expect(f.detailOrder).toEqual(['new', 'mid']);
      f.details.get('mid')!.resolve(detail('mid', true));
      expect((await result).capacityProposal).toEqual(detail('mid', true));
      await settle();
      expect(f.detailOrder).toEqual(['new', 'mid']);
      expect(f.app.getScopedProposalView).toHaveBeenCalledTimes(2);
    });

    it('reads at most six open proposals and falls back to the first detail when none has an estimate', async () => {
      const f = fixture();
      const result = f.run();
      f.answerIndependent();
      f.following.resolve(false);
      const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
      f.proposals.resolve(proposalsAnswer(ids.map((id) => summary(id))));
      for (const id of [...ids].reverse()) {
        await settle();
        const pending = f.details.get(id);
        if (!pending) break;
        pending.resolve(detail(id, false));
      }
      expect((await result).capacityProposal).toEqual(detail('p8', false));
      expect(f.detailOrder).toEqual(['p8', 'p7', 'p6', 'p5', 'p4', 'p3']);
    });

    it('returns null without detail reads when there are no open proposals', async () => {
      const f = fixture();
      const result = f.run();
      f.answerIndependent();
      f.following.resolve(false);
      f.proposals.resolve(proposalsAnswer([summary('done', 'DELIVERED')]));
      expect((await result).capacityProposal).toBeNull();
      expect(f.app.getScopedProposalView).not.toHaveBeenCalled();
    });

    it('skips the scan entirely for a non-public project', async () => {
      const f = fixture();
      const result = f.run(PRIVATE);
      f.answerIndependent();
      f.proposals.resolve(proposalsAnswer([summary('p1')]));
      const reads = await result;
      expect(reads.capacityProposal).toBeNull();
      expect(f.app.getScopedProposalView).not.toHaveBeenCalled();
    });
  });

  describe('following', () => {
    it('starts with the independent reads for an authenticated viewer of a public project', async () => {
      const f = fixture();
      const result = f.run();
      await settle();
      expect(f.app.isFollowingProject).toHaveBeenCalledTimes(1);
      f.following.resolve(true);
      f.answerIndependent();
      f.proposals.resolve(proposalsAnswer([]));
      expect((await result).following).toBe(true);
    });

    it('is false with no call for an anonymous viewer', async () => {
      const f = fixture();
      const result = f.run(PROJECT, null);
      f.answerIndependent();
      f.proposals.resolve(proposalsAnswer([]));
      expect((await result).following).toBe(false);
      expect(f.app.isFollowingProject).not.toHaveBeenCalled();
    });

    it('is false with no call for a non-public project', async () => {
      const f = fixture();
      const result = f.run(PRIVATE);
      f.answerIndependent();
      f.proposals.resolve(proposalsAnswer([]));
      expect((await result).following).toBe(false);
      expect(f.app.isFollowingProject).not.toHaveBeenCalled();
    });
  });

  describe('errors', () => {
    it('applies the injected guard to every scoped read and to each capacity detail, not to following', async () => {
      const guarded: string[] = [];
      const guard: ReadGuard = (fn) => {
        guarded.push('guard');
        return fn();
      };
      const f = fixture(guard);
      const result = f.run();
      f.answerIndependent();
      f.following.resolve(false);
      f.proposals.resolve(proposalsAnswer([summary('p1'), summary('p2')]));
      await settle();
      f.details.get('p2')!.resolve(detail('p2', false));
      await settle();
      f.details.get('p1')!.resolve(detail('p1', false));
      await result;
      expect(guarded).toHaveLength(9);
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
      f.answerIndependent();
      f.proposals.resolve(proposalsAnswer([]));
      f.following.resolve(false);
    });

    it('propagates a failed capacity detail read', async () => {
      const f = fixture();
      const result = f.run();
      f.answerIndependent();
      f.following.resolve(false);
      f.proposals.resolve(proposalsAnswer([summary('p1')]));
      await settle();
      const failure = new Error('detail unavailable');
      f.details.get('p1')!.reject(failure);
      await expect(result).rejects.toBe(failure);
    });

    it('propagates a failed following read', async () => {
      const f = fixture();
      const result = f.run();
      f.answerIndependent();
      f.proposals.resolve(proposalsAnswer([]));
      const failure = new Error('follow read unavailable');
      f.following.reject(failure);
      await expect(result).rejects.toBe(failure);
    });
  });
});
